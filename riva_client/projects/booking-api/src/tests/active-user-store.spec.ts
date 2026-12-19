// Behavioral tests for direct absolute users URLs, memory-only selection, cache/retry semantics, concurrency, and normalized errors.
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveUserStoreService } from 'booking-api';
import { createTestUsers } from '../testing/booking-fixtures';
import { configureHttpTesting } from '../testing/http-testing';

describe('ActiveUserStoreService', () => {
  let store: ActiveUserStoreService;
  let http: HttpTestingController;

  beforeEach(() => {
    configureHttpTesting();
    store = TestBed.inject(ActiveUserStoreService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('starts with empty read-only state and performs no constructor HTTP request', async () => {
    await expect(firstValueFrom(store.users$)).resolves.toEqual([]);
    await expect(firstValueFrom(store.activeUser$)).resolves.toBeNull();
    await expect(firstValueFrom(store.isLoading$)).resolves.toBe(false);
    await expect(firstValueFrom(store.loadError$)).resolves.toBeNull();
    http.expectNone('http://localhost:5050/v1/users');

    expect((store.users$ as unknown as { next?: unknown }).next).toBeUndefined();
    expect((store.activeUser$ as unknown as { next?: unknown }).next).toBeUndefined();
    expect((store.isLoading$ as unknown as { next?: unknown }).next).toBeUndefined();
    expect((store.loadError$ as unknown as { next?: unknown }).next).toBeUndefined();
  });

  it('does not mark loading active or reserve a request before the load Observable is subscribed', async () => {
    const load = store.loadUsers();

    await expect(firstValueFrom(store.isLoading$)).resolves.toBe(false);
    http.expectNone('http://localhost:5050/v1/users');

    const result = firstValueFrom(load);
    await expect(firstValueFrom(store.isLoading$)).resolves.toBe(true);
    const users = createTestUsers();
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    await expect(result).resolves.toEqual(users);
    await expect(firstValueFrom(store.isLoading$)).resolves.toBe(false);
  });

  it('loads in API order, auto-selects only the first user, and tracks loading transitions', async () => {
    const loading: boolean[] = [];
    const subscription = store.isLoading$.subscribe((value) => loading.push(value));
    const users = createTestUsers();
    const result = firstValueFrom(store.loadUsers());

    expect(loading).toEqual([false, true]);
    await expect(firstValueFrom(store.loadError$)).resolves.toBeNull();
    const request = http.expectOne('http://localhost:5050/v1/users');
    expect(request.request.method).toBe('GET');
    request.flush(users);

    await expect(result).resolves.toEqual(users);
    await expect(firstValueFrom(store.users$)).resolves.toEqual(users);
    await expect(firstValueFrom(store.activeUser$)).resolves.toEqual(users[0]);
    expect(loading).toEqual([false, true, false]);
    subscription.unsubscribe();
  });

  it('keeps activeUser null for a successful empty response', async () => {
    const result = firstValueFrom(store.loadUsers());
    http.expectOne('http://localhost:5050/v1/users').flush([]);
    await expect(result).resolves.toEqual([]);
    await expect(firstValueFrom(store.activeUser$)).resolves.toBeNull();
  });

  it('selects only an exact cached ID without HTTP or storage persistence', async () => {
    const localSet = vi.spyOn(Storage.prototype, 'setItem');
    const load = firstValueFrom(store.loadUsers());
    const users = createTestUsers();
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    await load;

    store.selectUser('user-2');
    await expect(firstValueFrom(store.activeUser$)).resolves.toEqual(users[1]);
    const selected = await firstValueFrom(store.activeUser$);

    for (const invalidId of ['unknown', '', ' ', 'USER-2', 'user-2 ']) {
      store.selectUser(invalidId);
      await expect(firstValueFrom(store.activeUser$)).resolves.toBe(selected);
      await expect(firstValueFrom(store.users$)).resolves.toEqual(users);
    }

    http.expectNone('http://localhost:5050/v1/users');
    expect(localSet).not.toHaveBeenCalled();
  });

  it('reuses a successful cache while forceReload bypasses it and preserves an existing selection', async () => {
    const users = createTestUsers();
    const initial = firstValueFrom(store.loadUsers());
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    await initial;
    store.selectUser('user-2');

    await expect(firstValueFrom(store.loadUsers())).resolves.toEqual(users);
    http.expectNone('http://localhost:5050/v1/users');

    const reloadedUsers = [users[0], users[1], { userId: 'user-4', name: 'Margaret' }];
    const reload = firstValueFrom(store.loadUsers(true));
    http.expectOne('http://localhost:5050/v1/users').flush(reloadedUsers);
    await expect(reload).resolves.toEqual(reloadedUsers);
    await expect(firstValueFrom(store.activeUser$)).resolves.toEqual(users[1]);
  });

  it('falls back to the first user when the selected user disappears on reload', async () => {
    const users = createTestUsers();
    const initial = firstValueFrom(store.loadUsers());
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    await initial;
    store.selectUser('user-3');

    const remaining = [users[1], users[0]];
    const reload = firstValueFrom(store.retryLoadUsers());
    http.expectOne('http://localhost:5050/v1/users').flush(remaining);
    await reload;
    await expect(firstValueFrom(store.activeUser$)).resolves.toEqual(users[1]);
  });

  it('clears the selection when a forced reload returns an empty list', async () => {
    const initial = firstValueFrom(store.loadUsers());
    http.expectOne('http://localhost:5050/v1/users').flush(createTestUsers());
    await initial;

    const reload = firstValueFrom(store.loadUsers(true));
    http.expectOne('http://localhost:5050/v1/users').flush([]);
    await reload;
    await expect(firstValueFrom(store.activeUser$)).resolves.toBeNull();
  });

  it('normalizes an initial failure, errors the returned Observable, and recovers on retry', async () => {
    const loading: boolean[] = [];
    const subscription = store.isLoading$.subscribe((value) => loading.push(value));
    const failed = firstValueFrom(store.loadUsers());
    const failureAssertion = expect(failed).rejects.toMatchObject({
      status: 503,
      kind: 'server',
      retryable: true,
    });
    http.expectOne('http://localhost:5050/v1/users').flush(
      { title: 'Unavailable', detail: 'Please retry shortly.' },
      { status: 503, statusText: 'Unavailable' },
    );
    await failureAssertion;

    await expect(firstValueFrom(store.users$)).resolves.toEqual([]);
    await expect(firstValueFrom(store.activeUser$)).resolves.toBeNull();
    await expect(firstValueFrom(store.loadError$)).resolves.toMatchObject({
      status: 503,
      detail: 'Please retry shortly.',
    });
    expect(loading).toEqual([false, true, false]);

    const users = createTestUsers();
    const retry = firstValueFrom(store.retryLoadUsers());
    await expect(firstValueFrom(store.loadError$)).resolves.toBeNull();
    await expect(firstValueFrom(store.isLoading$)).resolves.toBe(true);
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    await expect(retry).resolves.toEqual(users);
    await expect(firstValueFrom(store.loadError$)).resolves.toBeNull();
    await expect(firstValueFrom(store.activeUser$)).resolves.toEqual(users[0]);
    subscription.unsubscribe();
  });

  it('preserves cached users and selection after a failed reload without poisoning later retries', async () => {
    const users = createTestUsers();
    const initial = firstValueFrom(store.loadUsers());
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    await initial;
    store.selectUser('user-2');

    const failed = firstValueFrom(store.loadUsers(true));
    const failureAssertion = expect(failed).rejects.toMatchObject({
      status: 0,
      kind: 'network',
      retryable: true,
    });
    http.expectOne('http://localhost:5050/v1/users').error(new ProgressEvent('error'));
    await failureAssertion;
    await expect(firstValueFrom(store.users$)).resolves.toEqual(users);
    await expect(firstValueFrom(store.activeUser$)).resolves.toEqual(users[1]);
    await expect(firstValueFrom(store.loadError$)).resolves.toMatchObject({ kind: 'network' });

    const retry = firstValueFrom(store.loadUsers());
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    await expect(retry).resolves.toEqual(users);
    await expect(firstValueFrom(store.activeUser$)).resolves.toEqual(users[1]);
    await expect(firstValueFrom(store.loadError$)).resolves.toBeNull();
  });

  it('shares one in-flight request across concurrent callers and emits the same successful users', async () => {
    const users = createTestUsers();
    const first = firstValueFrom(store.loadUsers());
    const second = firstValueFrom(store.loadUsers());
    const third = firstValueFrom(store.retryLoadUsers());

    const requests = http.match('http://localhost:5050/v1/users');
    expect(requests).toHaveLength(1);
    requests[0].flush(users);
    await expect(Promise.all([first, second, third])).resolves.toEqual([users, users, users]);
  });

  it('does not cache a shared in-flight failure and permits a clean subsequent retry', async () => {
    const first = firstValueFrom(store.loadUsers());
    const second = firstValueFrom(store.loadUsers());
    const firstFailure = expect(first).rejects.toMatchObject({ kind: 'server', status: 500 });
    const secondFailure = expect(second).rejects.toMatchObject({ kind: 'server', status: 500 });
    http.expectOne('http://localhost:5050/v1/users').flush(null, { status: 500, statusText: 'Server Error' });
    await Promise.all([firstFailure, secondFailure]);

    const users = createTestUsers();
    const retry = firstValueFrom(store.loadUsers());
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    await expect(retry).resolves.toEqual(users);
    await expect(firstValueFrom(store.activeUser$)).resolves.toEqual(users[0]);
  });
});
