import { useRef } from 'react'

export default function PortalDrawer({ label, title, marker, className = '', children }) {
  const dialog = useRef(null)
  const opener = useRef(null)
  const close = () => dialog.current?.close()
  return <>
    <button className={`button drawer-trigger ${className}`} type="button" ref={opener}
      aria-label={label} aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>{marker || label}</button>
    <dialog ref={dialog} className="portal-drawer" aria-label={title}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
      onClose={() => { if (opener.current?.isConnected) opener.current.focus({ preventScroll: true }) }}>
      <div className="drawer-heading"><h2>{title}</h2><button type="button" onClick={close} aria-label={`Close ${title.toLowerCase()}`}>Close</button></div>
      {children(close)}
    </dialog>
  </>
}
