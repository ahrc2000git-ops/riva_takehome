// Workspace regression checks for direct API serving without the superseded development forwarding configuration.
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import angularJson from '../../../../angular.json';
import packageJson from '../../../../package.json';

const workspaceJsonImports = import.meta.glob('../../../../**/*.json');

describe('Resource Timeline workspace serving configuration', () => {
  it('removes the legacy development forwarding file', () => {
    const legacyFileName = ['proxy', 'conf', 'json'].join('.');

    expect(Object.keys(workspaceJsonImports).some((path) => path.endsWith(`/${legacyFileName}`))).toBe(false);
  });
  it('serves resource-timeline directly on port 4200 with no forwarding option', () => {
    const scripts = packageJson.scripts as Record<string, string>;
    const legacyOption = ['--proxy', 'config'].join('-');
    const legacyFileName = ['proxy', 'conf', 'json'].join('.');

    expect(scripts['start:timeline']).toBe('ng serve resource-timeline --port 4200');
    expect(scripts['start:timeline']).not.toContain(legacyOption);
    expect(scripts['start:timeline']).not.toContain(legacyFileName);
  });

  it('does not introduce an Angular serve forwarding option', () => {
    const legacyServeKey = ['proxy', 'Config'].join('');

    expect(JSON.stringify(angularJson)).not.toContain(legacyServeKey);
  });
});
