import type { AppSpecInput } from '../spec/types.js';

/** Fixture specs for planner tests (and downstream stages that need a sample plan). */
export const todoSpecInput: AppSpecInput = {
  name: 'Todo App',
  description: 'A simple todo list with due dates and user accounts.',
  features: [
    'User login',
    'Manage todos',
    { title: 'Delete todo', priority: 'should' },
    { title: 'Search', priority: 'could' },
  ],
  constraints: { database: 'SQLite' },
  ui: true,
};

export const minimalSpecInput: AppSpecInput = {
  name: 'Ping',
  description: 'Responds to health checks.',
};
