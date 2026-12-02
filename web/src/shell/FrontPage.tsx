import { useEffect } from 'react'
import { TaoTeardrop, GoogleMark } from './signin/marks'
import './signin.css'

/** The front page (design F 2050 v3, docs/design). Its button lets the person into the app; real Google sign-in comes
 * later, and the line under the button says so. No network call is made here. */
export function FrontPage({ onEnter }: { onEnter: () => void }) {
  useEffect(() => { document.title = 'TAO Admin · Sign in' }, [])
  return (
    <div className="si-page">
      <div className="si-bg" aria-hidden="true">
        <div className="si-light si-l1" /><div className="si-light si-l2" /><div className="si-light si-l3" />
      </div>

      <header className="si-maker">
        <TaoTeardrop />
        <span>A <b>TAO Solutions</b> product</span>
      </header>

      <main className="si-centre">
        <div className="si-portal">
          <Portal />
          <h1><b>TAO</b> Admin</h1>
          <p className="si-sub">Portal</p>
          <button className="si-google" type="button" onClick={onEnter} aria-describedby="si-note">
            <span className="si-g"><GoogleMark /></span>
            Continue with Google
          </button>
          <p className="si-note" id="si-note">Google sign-in is not switched on yet. This button opens the app.</p>
        </div>
      </main>
    </div>
  )
}

/** The decorative portal: a dial of sixty ticks, arcs, two orbits, a halo and the glass core with its centre point. */
function Portal() {
  return (
    <div className="si-orbit" aria-hidden="true" data-testid="front-portal">
      <svg viewBox="0 0 360 360">
        <defs>
          <linearGradient id="si-arc-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" className="si-stop-purple" stopOpacity=".9" /><stop offset="1" className="si-stop-purple" stopOpacity="0" /></linearGradient>
          <linearGradient id="si-arc-b" x1="1" y1="0" x2="0" y2="1"><stop offset="0" className="si-stop-indigo" stopOpacity=".55" /><stop offset="1" className="si-stop-indigo" stopOpacity="0" /></linearGradient>
        </defs>
        {/* the dial: sixty fine ticks, every fifth one longer */}
        <g className="si-dial">
          <circle className="si-tick" cx="180" cy="180" r="176" fill="none" strokeOpacity=".22" strokeWidth="5" strokeDasharray="1 17.43" />
          <circle className="si-tick5" cx="180" cy="180" r="174" fill="none" strokeOpacity=".5" strokeWidth="9" strokeDasharray="1.4 90.71" />
        </g>
        <g className="si-arcs">
          <circle cx="180" cy="180" r="140" fill="none" stroke="url(#si-arc-a)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="210 670" />
          <circle cx="180" cy="180" r="140" fill="none" stroke="url(#si-arc-b)" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="90 790" strokeDashoffset="-470" />
        </g>
        <g className="si-arcs2">
          <circle cx="180" cy="180" r="100" fill="none" stroke="url(#si-arc-a)" strokeWidth="2" strokeLinecap="round" strokeDasharray="120 508" />
        </g>
      </svg>
      <span className="si-ring si-r2" /><span className="si-ring si-r1" />
      <div className="si-halo" />
      <div className="si-core" />
      <div className="si-iris"><i /><i /><b /></div>
    </div>
  )
}
