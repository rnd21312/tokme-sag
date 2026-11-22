import assert from 'node:assert/strict';
import test from 'node:test';
import { pageFromLocation, pagePath } from './appRoutes.ts';

test('chat, calendar and notes can be entered through their own URLs', () => {
  for (const page of ['assistant', 'calendar', 'journal', 'tasks'] as const) {
    assert.equal(pageFromLocation({ pathname: pagePath(page), search: '' }), page);
  }
});

test('old push links resolve to tasks and explicit paths take precedence', () => {
  assert.equal(pageFromLocation({ pathname: '/', search: '?tab=tasks' }), 'tasks');
  assert.equal(pageFromLocation({ pathname: '/calendar/', search: '?tab=tasks' }), 'calendar');
  assert.equal(pageFromLocation({ pathname: '/', search: '?tab=constructor' }), 'assistant');
  assert.equal(pageFromLocation({ pathname: '/missing', search: '?tab=tasks' }), 'assistant');
});
