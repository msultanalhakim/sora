import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}
interface State {
  error: Error | null
}

/** Menangkap error render agar satu komponen yang gagal tidak membuat seluruh halaman putih. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[UI error]', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div style={{ maxWidth: 480, margin: '15vh auto', padding: 24, textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ fontSize: 20, fontWeight: 600, marginBottom: 8 }}>Terjadi kesalahan pada tampilan</h1>
        <p style={{ color: '#64748b', fontSize: 14, marginBottom: 16 }}>Data Anda aman. Muat ulang halaman untuk melanjutkan.</p>
        <button
          onClick={() => window.location.reload()}
          style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
        >
          Muat ulang
        </button>
      </div>
    )
  }
}
