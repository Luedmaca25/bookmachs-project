import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title?: string;
  message: string | React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
  isLoading?: boolean;
  icon?: string;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title = '¿Estás seguro?',
  message,
  confirmText = 'Eliminar',
  cancelText = 'Cancelar',
  isDanger = true,
  isLoading = false,
  icon,
}) => {
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const originalBodyOverflow = document.body.style.overflow;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  const defaultIcon = isDanger ? 'fa-solid fa-trash-can' : 'fa-solid fa-circle-question';

  return createPortal(
    <div
      ref={overlayRef}
      className="guest-limit-modal-overlay confirm-modal-overlay"
      onClick={isLoading ? undefined : onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        className="guest-limit-modal-card confirm-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="guest-limit-close-btn"
          onClick={onClose}
          disabled={isLoading}
          aria-label="Cerrar modal"
          title="Cerrar modal"
        >
          <i className="fa-solid fa-xmark"></i>
        </button>

        <div className="guest-limit-modal-body confirm-modal-body">
          <div className={`confirm-modal-icon-wrapper ${isDanger ? 'danger' : 'primary'}`}>
            <i className={icon || defaultIcon}></i>
          </div>

          <h3 id="confirm-dialog-title" className="confirm-modal-title">
            {title}
          </h3>

          <div className="confirm-modal-description">
            {message}
          </div>

          <div className="confirm-modal-actions">
            <button
              type="button"
              className="confirm-modal-btn btn-cancel"
              onClick={onClose}
              disabled={isLoading}
            >
              {cancelText}
            </button>

            <button
              type="button"
              className={`confirm-modal-btn ${isDanger ? 'btn-confirm-danger' : 'btn-confirm-primary'}`}
              onClick={onConfirm}
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '6px' }}></i>
                  <span>Eliminando...</span>
                </>
              ) : (
                <>
                  {isDanger && <i className="fa-solid fa-trash-can" style={{ marginRight: '6px' }}></i>}
                  <span>{confirmText}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
