// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App';

afterEach(() => cleanup());

describe('admin session recovery', () => {
  it('returns the admin user to login when a protected request reports an expired session', async () => {
    window.history.pushState({}, '', '/admin/login');
    render(<App />);
    await waitFor(() => expect(document.querySelector('.route-loading')).toBeNull(), { timeout: 5000 });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Email' }), { target: { value: 'admin@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demo-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    await waitFor(() => expect(window.location.pathname).toBe('/admin'));

    window.dispatchEvent(new CustomEvent('zeal:unauthorized', { detail: { path: '/api/admin/overview' } }));

    expect(await screen.findByRole('heading', { name: 'Admin sign in' })).toBeTruthy();
    expect(window.location.pathname).toBe('/admin/login');
  });
});
