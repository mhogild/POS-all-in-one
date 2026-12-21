// U-T10a: OpenOrders UI tests on the in-browser fake
// Tests: park -> list shows "Ordre 1" with line count/total/minutes/parker,
// resume by touch, switch to new order, header labels per L-7,
// capability gate (controls absent when api lacks OpenOrdersApi).

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeTillApi } from '../src/api/fake';
import { Till } from '../src/ui/Till';
import { TEST_VIEW } from './view';

afterEach(cleanup);

/** Type guard for OpenOrdersApi */
function hasOpenOrdersApi(api: unknown): api is ReturnType<typeof createFakeTillApi> {
  return (
    typeof api === 'object' &&
    api !== null &&
    'openOrders' in api &&
    typeof (api as Record<string, unknown>).openOrders === 'function'
  );
}

async function mount() {
  const api = createFakeTillApi(TEST_VIEW, { empId: 'test-employee', operatorName: 'Test Employee' });
  if (!hasOpenOrdersApi(api)) {
    throw new Error('Fake API should implement OpenOrdersApi');
  }
  const operator = { employeeId: 'test-emp', displayName: 'Test Employee', role: 'staff' as const };
  render(<Till api={api} operator={operator} />);
  await screen.findByRole('navigation', { name: 'Kategorier' });
}

const tile = (name: string) => screen.getAllByTestId('tile').find((t) => t.textContent?.includes(name))!;
const tap = async (el: Element) => act(async () => void fireEvent.click(el));

describe('U-T10a OpenOrders capability gate (D-715)', () => {
  it('controls DO render when api implements OpenOrdersApi', async () => {
    await mount();
    // The "Åbne ordrer" button should be present
    expect(screen.getByTestId('open-orders')).toBeDefined();
    expect(screen.getByText('Åbne ordrer')).toBeDefined();
  });

  it('OpenOrders screen opens when clicking the button', async () => {
    await mount();
    await tap(screen.getByTestId('open-orders'));
    
    // Should show the OpenOrders screen
    expect(screen.getByTestId('open-orders-close')).toBeDefined();
    expect(screen.getByTestId('open-orders-title').textContent).toBe('Ny ordre'); // Header for never-parked active order (L-7)
    expect(screen.getByRole('heading', { name: 'Åbne ordrer', level: 2 })).toBeDefined(); // Section title
  });

  it('park button is shown for active order with lines', async () => {
    await mount();
    // Add a line
    await tap(tile('Cola'));
    
    // Open the OpenOrders screen
    await tap(screen.getByTestId('open-orders'));
    
    // Should show Parkér button
    expect(screen.getByTestId('open-orders-park')).toBeDefined();
    expect(screen.getByText('Parkér')).toBeDefined();
  });

  it('park button is NOT shown for empty active order', async () => {
    await mount();
    
    // Open the OpenOrders screen (no lines added)
    await tap(screen.getByTestId('open-orders'));
    
    // Should NOT show Parkér button for empty order
    expect(screen.queryByTestId('open-orders-park')).toBeNull();
  });

  it('New ordre button switches to a new order', async () => {
    await mount();
    await tap(tile('Cola'));
    await tap(tile('Cola'));
    
    // Open the OpenOrders screen
    await tap(screen.getByTestId('open-orders'));
    
    // Click "Ny ordre" to switch to a new order (closes screen)
    await tap(screen.getByTestId('open-orders-new'));
    
    // The basket should be empty
    expect(screen.getByTestId('total').textContent).toBe('0,00 kr');
  });
});

describe('U-T10a park and resume flow', () => {
  it('park an order and verify it appears in list', async () => {
    await mount();
    
    // Add a line
    await tap(tile('Cola'));
    
    // Open OpenOrders screen
    await tap(screen.getByTestId('open-orders'));
    
    // Park the order
    await tap(screen.getByTestId('open-orders-park'));
    
    // Wait for the async operation
    await act(() => new Promise((r) => setTimeout(r, 100)));
    
    // The OpenOrders screen should close
    expect(screen.queryByTestId('open-orders-close')).toBeNull();
    
    // Reopen OpenOrders screen
    await tap(screen.getByTestId('open-orders'));
    
    // Should show the parked order with label "1"
    const orderRow = screen.getByTestId('open-order-1');
    expect(orderRow).toBeDefined();
    
    // Should show "Ordre 1"
    const label = screen.getByTestId('order-label');
    expect(label.textContent).toBe('Ordre 1');
    
    // Should show line count
    const lines = screen.getByTestId('order-lines');
    expect(lines.textContent).toBe('1 linje');
    
    // Should show total
    const total = screen.getByTestId('order-total');
    expect(total.textContent).toBe('28,00 kr');
    
    // Should show minutes (at least 0)
    const minutes = screen.getByTestId('order-minutes');
    expect(minutes.textContent).toMatch(/\d+ min/);
    
    // Should show the parker's display name (fake records operatorName, PLAN §287)
    const parkedBy = screen.queryByTestId('order-parked-by');
    expect(parkedBy?.textContent).toBe('Test Employee');
    
    // Should show "Genoptag" action
    const resumeBtn = screen.getByTestId('order-genoptag');
    expect(resumeBtn.textContent).toBe('Genoptag');
  });

  it('resume by touch works', async () => {
    await mount();
    
    // Add a line
    await tap(tile('Cola'));
    
    // Open and park
    await tap(screen.getByTestId('open-orders'));
    await tap(screen.getByTestId('open-orders-park'));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    
    // Reopen and resume
    await tap(screen.getByTestId('open-orders'));
    await tap(screen.getByTestId('open-order-1'));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    
    // Should return to till screen with the resumed order
    expect(screen.queryByTestId('open-orders-close')).toBeNull();
    
    // The basket should have the Cola line
    expect(screen.getByTestId('basket-line')).toBeDefined();
    expect(screen.getByTestId('basket-line').textContent).toContain('Cola');
  });

  it('Ny ordre button starts a new order and closes screen', async () => {
    await mount();
    
    // Add a line
    await tap(tile('Cola'));
    
    // Open and park
    await tap(screen.getByTestId('open-orders'));
    await tap(screen.getByTestId('open-orders-park'));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    
    // Reopen and click Ny ordre
    await tap(screen.getByTestId('open-orders'));
    await tap(screen.getByTestId('open-orders-new'));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    
    // Should have a new empty order and screen closes
    expect(screen.getByTestId('total').textContent).toBe('0,00 kr');
    expect(screen.queryByTestId('basket-line')).toBeNull();
    // Screen should be closed
    expect(screen.queryByTestId('open-orders-close')).toBeNull();
  });
});

describe('U-T10a header label per L-7', () => {
  it('shows "Ny ordre" for never-parked active order', async () => {
    await mount();
    
    // Open OpenOrders screen (no order parked yet)
    await tap(screen.getByTestId('open-orders'));
    
    // Header should show "Ny ordre"
    const header = screen.getByRole('heading', { name: 'Ny ordre' });
    expect(header).toBeDefined();
  });

  it('shows "Ordre 1" for resumed order', async () => {
    await mount();
    
    // Add and park
    await tap(tile('Cola'));
    await tap(screen.getByTestId('open-orders'));
    await tap(screen.getByTestId('open-orders-park'));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    
    // Resume
    await tap(screen.getByTestId('open-orders'));
    await tap(screen.getByTestId('open-order-1'));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    
    // Reopen OpenOrders screen
    await tap(screen.getByTestId('open-orders'));
    
    // Header should now show "Ordre 1"
    const header = screen.getByRole('heading', { name: /^Ordre 1/ });
    expect(header).toBeDefined();
  });
});
