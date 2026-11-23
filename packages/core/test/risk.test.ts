import { describe, expect, it } from 'vitest';
import { taskRisk } from '../src/brain/risk.js';

describe('a task’s risk (1.1, review by risk)', () => {
  it('small with nothing sensitive is low', () => {
    expect(taskRisk({ lines: 40, files: ['src/sum.js', 'test/sum.test.js'] })).toEqual({
      risk: 'low',
      why: '40 lines, no sensitive files',
    });
  });

  it('in between is medium', () => {
    expect(taskRisk({ lines: 200, files: ['src/page.tsx'] }).risk).toBe('medium');
  });

  it.each([
    ['src/auth/session.ts', 'security or payment code'],
    ['app/api/payment/route.ts', 'security or payment code'],
    ['.env.example', 'secrets or credentials'],
    ['db/migrations/0004_add_users.sql', 'a database migration or schema'],
    ['package.json', 'dependencies'],
    ['web/pnpm-lock.yaml', 'dependencies'],
    ['.github/workflows/ci.yml', 'CI or deploy settings'],
    ['Dockerfile', 'CI or deploy settings'],
  ])('%s is always high: %s', (file, why) => {
    expect(taskRisk({ lines: 3, files: ['README.md', file] })).toEqual({
      risk: 'high',
      why: `it changes ${why}`,
    });
  });

  it('a planner’s high rating or a large change is high', () => {
    expect(
      taskRisk({ lines: 10, files: ['a.ts'], estimate: { files: [], lines: 10, risk: 'high' } }),
    ).toEqual({ risk: 'high', why: 'the planner rated it high risk' });
    expect(taskRisk({ lines: 900, files: ['a.ts'] })).toEqual({
      risk: 'high',
      why: 'a large change (900 lines)',
    });
  });

  it('Windows paths count the same', () => {
    expect(taskRisk({ lines: 3, files: ['src\\auth\\login.ts'] }).risk).toBe('high');
  });
});
