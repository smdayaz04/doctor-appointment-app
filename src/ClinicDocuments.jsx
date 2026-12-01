import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clinic, doctor } from './clinicDetails'

export function PrintDocument({ title, children }) {
  const dialog = useRef(null)
  const content = useRef(null)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')

  async function downloadPdf() {
    setGenerating(true)
    setError('')
    try {
      const { jsPDF } = await import('jspdf')
      const logoResponse = await fetch('/clinic-192.png')
      if (!logoResponse.ok) throw new Error('Clinic logo unavailable')
      const logo = new Uint8Array(await logoResponse.arrayBuffer())
      const text = content.current.innerText.replaceAll('₹', 'INR ')
      if (/[^\s\u0020-\u007E\u00A0-\u00FF\u2010-\u2015\u2018-\u201D\u2022]/u.test(text)) {
        setError('Use Print / save as PDF to preserve all characters in this document.')
        return
      }
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
      pdf.setProperties({ title, creator: clinic })
      const pageHeader = () => {
        pdf.addImage(logo, 'PNG', 17, 12, 12, 12)
        pdf.setTextColor('#16324F')
        pdf.setFontSize(13)
        pdf.text(clinic, 33, 17)
        pdf.setFontSize(10)
        pdf.text(doctor, 33, 23)
        pdf.setDrawColor('#E2E8F0')
        pdf.line(17, 29, 193, 29)
      }
      pageHeader()
      pdf.setFontSize(20)
      pdf.text(title, 17, 41)
      pdf.setTextColor('#243447')
      pdf.setFontSize(11)
      let y = 50
      for (const paragraph of text.split('\n')) {
        for (const line of pdf.splitTextToSize(paragraph.replaceAll('\t', '    '), 176)) {
          if (y > 278) {
            pdf.addPage()
            pageHeader()
            pdf.setTextColor('#243447')
            pdf.setFontSize(11)
            y = 38
          }
          pdf.text(line, 17, y)
          y += 5.5
        }
      }
      pdf.save(`clinic-${title.toLowerCase().replaceAll(' ', '-')}.pdf`)
    } catch {
      setError('Could not create the download. Use Print / save as PDF to save a copy.')
    } finally {
      setGenerating(false)
    }
  }

  return <>
    <button type="button" onClick={() => dialog.current.showModal()}>View / print</button>
    {createPortal(<dialog ref={dialog} className="clinic-document" aria-label={title}>
      <article>
        <header><img src="/clinic-192.png" alt="" width="42" height="42" />
          <div><strong>{clinic}</strong><div>{doctor}</div></div></header>
        <h2>{title}</h2>
        <div ref={content}>{children}</div>
      </article>
      {error && <p className="print-controls" role="alert">{error}</p>}
      <div className="actions print-controls">
        <button type="button" disabled={generating} onClick={downloadPdf}>{generating ? 'Creating PDF…' : 'Download PDF'}</button>
        <button type="button" onClick={() => window.print()}>Print / save as PDF</button>
        <button type="button" onClick={() => dialog.current.close()}>Close</button></div>
    </dialog>, document.body)}
  </>
}
