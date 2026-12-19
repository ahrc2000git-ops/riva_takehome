// Workspace checks for Riva Stays registration, strict test/build targets, aggregate scripts, and direct API serving.
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import angularJson from '../../../../angular.json';
import packageJson from '../../../../package.json';
import workspaceTsconfig from '../../../../tsconfig.json';

const workspaceJsonImports = import.meta.glob('../../../../**/*.json');

type AngularProject = {
  projectType?: string;
  root?: string;
  sourceRoot?: string;
  architect?: Record<string, {
    builder?: string;
    options?: Record<string, unknown>;
  }>;
};

/** Returns the registered Riva Stays Angular project. Inputs: none. Output: typed workspace project configuration. */
function staysProject(): AngularProject {
  return (angularJson.projects as Record<string, AngularProject>)['riva-stays'];
}

describe('Riva Stays workspace configuration', () => {
  it('registers a standalone application with strict application and test TypeScript configurations', () => {
    const project = staysProject();
    expect(project.projectType).toBe('application');
    expect(project.root).toBe('projects/riva-stays');
    expect(project.sourceRoot).toBe('projects/riva-stays/src');
    expect(project.architect?.['build']?.builder).toBe('@angular/build:application');
    expect(project.architect?.['build']?.options).toMatchObject({
      browser: 'projects/riva-stays/src/main.ts',
      index: 'projects/riva-stays/src/index.html',
      styles: ['projects/riva-stays/src/styles.css'],
      tsConfig: 'projects/riva-stays/tsconfig.app.json',
    });
    expect(project.architect?.['serve']?.builder).toBe('@angular/build:dev-server');
    expect(project.architect?.['test']?.builder).toBe('@angular/build:unit-test');
    expect(project.architect?.['test']?.options).toMatchObject({
      tsConfig: 'projects/riva-stays/tsconfig.spec.json',
      setupFiles: ['projects/riva-stays/src/test-setup.ts'],
    });
    expect(workspaceTsconfig.compilerOptions.strict).toBe(true);
    expect(workspaceTsconfig.angularCompilerOptions.strictTemplates).toBe(true);
  });

  it('defines the exact port-4201 startup and ordered aggregate build/test scripts', () => {
    const scripts = packageJson.scripts as Record<string, string>;
    expect(scripts['start:stays']).toBe('ng serve riva-stays --port 4201');
    expect(scripts['build:all']).toBe(
      'npm run build:api && ng build resource-timeline && ng build riva-stays',
    );
    expect(scripts['test:all']).toBe(
      'npm run test:api && ng test resource-timeline --watch=false && ng test riva-stays --watch=false',
    );
    expect(scripts['start:timeline']).toBe('ng serve resource-timeline --port 4200');
    expect(scripts['build:api']).toBe('ng build booking-api --configuration production');
    expect(scripts['test:api']).toBe('ng test booking-api --watch=false');
  });

  it('keeps direct absolute API configuration and introduces no development proxy', () => {
    const scripts = packageJson.scripts as Record<string, string>;
    const legacyOption = ['--proxy', 'config'].join('-');
    const legacyFileName = ['proxy', 'conf', 'json'].join('.');
    const legacyServeKey = ['proxy', 'Config'].join('');

    expect(scripts['start:stays']).not.toContain(legacyOption);
    expect(scripts['start:stays']).not.toContain(legacyFileName);
    expect(JSON.stringify(angularJson)).not.toContain(legacyServeKey);
    expect(Object.keys(workspaceJsonImports).some((path) => path.endsWith(`/${legacyFileName}`))).toBe(false);
  });
});
