interface Props {
  title: string
  message: string
  onDismiss: () => void
}

export function ErrorBanner({ title, message, onDismiss }: Props) {
  return (
    <div className="error-banner" role="alert">
      <div className="error-banner-body">
        <strong>{title}</strong>
        <p>{message}</p>
      </div>
      <button type="button" className="error-banner-dismiss" onClick={onDismiss} aria-label="Dismiss">
        ×
      </button>
    </div>
  )
}
