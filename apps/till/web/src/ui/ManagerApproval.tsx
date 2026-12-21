/**
 * U-T8c: Manager approval dialog for line changes on foreign lines (6-A = A, D-717).
 * Collects manager tile + PIN in the same request (combined-request shape 1).
 * Danish strings, consistent with existing components.
 * Never logs PINs.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OperatorDto } from '../../../shared/api';
import { COPY } from '../copy';

interface ManagerApprovalProps {
  isOpen: boolean;
  onClose: () => void;
  onApprove: (managerEmployeeId: string, managerPin: string) => void;
  title?: string;
  message?: string;
  operators?: readonly OperatorDto[];
  externalError?: string | null;
}

const PIN_LENGTH_MIN = 4;
const PIN_LENGTH_MAX = 6;

export function ManagerApproval({
  isOpen,
  onClose,
  onApprove,
  title,
  message,
  operators = [],
  externalError = null,
}: ManagerApprovalProps): React.ReactElement {
  const [selectedManagerId, setSelectedManagerId] = useState<string>('');
  const [pin, setPin] = useState<string>('');
  const [internalError, setInternalError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Open/close the dialog
  useEffect(() => {
    if (!dialogRef.current) return;
    if (isOpen) {
      dialogRef.current.showModal();
      setPin('');
      setInternalError(null);
      // If there's only one manager, pre-select them
      if (operators.length === 1 && operators[0]) {
        setSelectedManagerId(operators[0].employeeId);
      }
    } else {
      dialogRef.current.close();
    }
  }, [isOpen, operators]);

  const handleClose = useCallback(() => {
    setPin('');
    setInternalError(null);
    onClose();
  }, [onClose]);

  const handleClearPin = useCallback(() => {
    setPin('');
    setInternalError(null);
  }, []);

  const handleSelectManager = useCallback((employeeId: string) => {
    setSelectedManagerId(employeeId);
    setInternalError(null);
  }, []);

  const handlePinChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    // Only allow digits
    if (/^[0-9]*$/.test(value)) {
      setPin(value);
      setInternalError(null);
    }
  }, []);

  const handlePinKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleApprove();
    } else if (e.key === 'Escape') {
      handleClose();
    }
  }, []);

  const handleApprove = useCallback(() => {
    // Validate
    if (!selectedManagerId) {
      setInternalError(COPY.managerApproval.managerRequired);
      return;
    }
    if (pin.length < PIN_LENGTH_MIN || pin.length > PIN_LENGTH_MAX) {
      setInternalError(COPY.managerApproval.invalidPin);
      return;
    }
    
    onApprove(selectedManagerId, pin);
    // Clear PIN from memory
    setPin('');
  }, [selectedManagerId, pin, onApprove]);

  const canApprove = selectedManagerId && pin.length >= PIN_LENGTH_MIN && pin.length <= PIN_LENGTH_MAX;

  // Get the display name for a manager
  const getManagerName = useCallback((employeeId: string): string => {
    const op = operators.find((o) => o.employeeId === employeeId);
    return op?.displayName ?? employeeId;
  }, [operators]);

  if (!isOpen) return <></>;

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      onClose={handleClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
          e.preventDefault();
          handleClose();
        }
      }}
      data-testid="manager-approval-dialog"
    >
      <header className="modal-header">
        <h2>{title}</h2>
        <button type="button" className="close-button" onClick={handleClose} aria-label={COPY.managerApproval.close} data-testid="manager-approval-close">
          &times;
        </button>
      </header>
      
      <main>
        <p>{message}</p>
        
        {/* Manager selection */}
        <section className="manager-select">
          <label>{COPY.managerApproval.manager}</label>
          <select
            value={selectedManagerId}
            onChange={(e) => handleSelectManager(e.target.value)}
            disabled={operators.length <= 1}
            data-testid="manager-approval-select"
          >
            {operators.length === 0 ? (
              <option value="">{COPY.managerApproval.selectManager}</option>
            ) : (
              operators.map((op) => (
                <option key={op.employeeId} value={op.employeeId}>
                  {op.displayName}
                </option>
              ))
            )}
          </select>
        </section>

        {/* PIN entry */}
        <section className="pin-entry">
          <label htmlFor="manager-pin">{COPY.managerApproval.pin}</label>
          <div className="pin-input-container">
            <input
              id="manager-pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={PIN_LENGTH_MAX}
              value={pin}
              onChange={handlePinChange}
              onKeyDown={handlePinKeyDown}
              placeholder={COPY.managerApproval.enterPin}
              autoFocus={operators.length > 0}
              autoComplete="one-time-code"
              data-testid="manager-approval-pin"
            />
            {pin && (
              <button type="button" className="clear-button" onClick={handleClearPin} aria-label={COPY.managerApproval.clear} data-testid="manager-approval-clear-pin">
                &times;
              </button>
            )}
          </div>
        </section>

        {/* Error - show external error from props, then internal error */}
        {(externalError || internalError) && <div className="error" data-testid="manager-approval-error">{externalError ?? internalError}</div>}

        {/* Buttons */}
        <footer className="modal-buttons">
          <button type="button" className="secondary" onClick={handleClose} data-testid="manager-approval-cancel">
            {COPY.managerApproval.cancel}
          </button>
          <button
            type="button"
            className="primary"
            onClick={handleApprove}
            disabled={!canApprove}
            data-testid="manager-approval-approve"
          >
            {COPY.managerApproval.approve}
          </button>
        </footer>
      </main>
    </dialog>
  );
 }
