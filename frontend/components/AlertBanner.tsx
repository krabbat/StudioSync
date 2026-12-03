interface AlertBannerProps {
    type: 'info' | 'warning' | 'error' | 'success'
    message: string
    actionLabel?: string
    onAction?: () => void
    onDismiss?: () => void
}

export default function AlertBanner({ type, message, actionLabel, onAction, onDismiss }: AlertBannerProps) {
    const styles = {
        info: 'bg-information-soft border-blue-500 text-information',
        warning: 'bg-warning-soft border-yellow-500 text-warning',
        error: 'bg-error-soft border-red-500 text-error',
        success: 'bg-success-soft border-green-500 text-success',
    }

    const icons = {
        info: 'ℹ️',
        warning: '⚠️',
        error: '🔴',
        success: '✅',
    }

    return (
        <div className={`px-6 py-4 border-l-4 rounded-r-lg ${styles[type]} flex items-center justify-between`}>
            <div className="flex items-center space-x-3">
                <span className="text-2xl">{icons[type]}</span>
                <p className="font-medium">{message}</p>
            </div>
            <div className="flex items-center space-x-2">
                {actionLabel && onAction && (
                    <button
                        onClick={onAction}
                        className="px-4 py-1 bg-card/80 hover:bg-accent rounded font-medium text-sm transition-colors"
                    >
                        {actionLabel}
                    </button>
                )}
                {onDismiss && (
                    <button
                        onClick={onDismiss}
                        className="p-1 hover:bg-accent/50 rounded transition-colors"
                    >
                        ✕
                    </button>
                )}
            </div>
        </div>
    )
}
