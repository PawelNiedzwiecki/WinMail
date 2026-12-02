import { RotateCw, WifiOff } from 'lucide-react'
import { errorKind, type AccountProblem } from '@shared/errors'

/** The one calm banner shown instead of per-account errors while there is no network. */
export function OfflineNote() {
  return (
    <div className="list-offline" role="status">
      <WifiOff size={14} strokeWidth={1.8} aria-hidden />
      <span>Offline: showing mail saved on this PC</span>
    </div>
  )
}

/** Retry, and Sign in again when the server refused the sign-in. */
export function ProblemActions(p: { message: string; onRetry: () => void; onSignIn?: () => void }) {
  return (
    <span className="problem-actions">
      {p.onSignIn && errorKind(p.message) === 'auth' && (
        <button className="problem-btn is-primary" onClick={p.onSignIn}>
          Sign in again
        </button>
      )}
      <button className="problem-btn" onClick={p.onRetry}>
        <RotateCw size={11} strokeWidth={2} aria-hidden />
        Retry
      </button>
    </span>
  )
}

/** The message list's errors, one per account, each with what can be done about it. */
export function ProblemList(p: {
  problems: AccountProblem[]
  /** account id -> its name, put before the error when the list spans several accounts */
  names: Record<string, string>
  onRetry: () => void
  onSignIn: (accountId: string) => void
}) {
  return (
    <div className="list-error" role="alert">
      {p.problems.map((x, i) => (
        <div key={x.accountId ?? `list-${i}`} className="problem">
          <span className="problem-text">
            {x.accountId && p.names[x.accountId] ? `${p.names[x.accountId]}: ` : ''}
            {x.message}
          </span>
          <ProblemActions
            message={x.message}
            onRetry={p.onRetry}
            onSignIn={x.accountId ? () => p.onSignIn(x.accountId!) : undefined}
          />
        </div>
      ))}
    </div>
  )
}
