// @vitest-environment jsdom
// Wave H: Me.features.news leaves news and adverse media out of Help. Both states.
import '@/design/test-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ROLES, type Role } from '@/shell/roles'
import { sessionStore } from '@/shell/session'
import { headerStore } from '@/shell/header'
import { ToastProvider } from '@/design/components'
import { mockApi } from '@/shell/__tests__/mockApi'
import { HelpView, contentFor, forNews, forRole, linkTargets, sectionText, GLOSSARY_ID, type HelpShell } from '../HelpPage'
import { ADMIN_HELP, PARTNER_HELP, type HelpContent } from '../content'

const WORDS = /news|adverse|sanction|gdelt|google/i
/** Everything a reader sees: page intro, each section (title, intro, steps, points, table) and the glossary. */
const shownText = (c: HelpContent) => [c.intro, ...c.sections.map(sectionText), ...c.glossary.map(g => `${g.term} ${g.meaning}`)].join('\n')

beforeEach(() => { localStorage.clear(); headerStore.clear(); mockApi({}); sessionStore.reset() })
afterEach(() => { vi.unstubAllGlobals(); sessionStore.reset() })

function renderView(shell: HelpShell, role: Role) {
  return render(<MemoryRouter initialEntries={[shell === 'admin' ? '/admin/help' : `/${shell}/help`]}><ToastProvider><HelpView shell={shell} role={role} /></ToastProvider></MemoryRouter>)
}

describe('help content with news off', () => {
  for (const [name, c] of [['TAO Admin shell', ADMIN_HELP], ['partner shells', PARTNER_HELP]] as const) {
    it(`${name}: no text about news, adverse media, sanctions or news sources`, () => {
      const off = forNews(c, false)
      expect(shownText(off)).not.toMatch(WORDS)
      expect(off.sections.some(s => s.id === 'news-adverse')).toBe(false)
      expect(off.glossary.some(g => g.term === 'Adverse media')).toBe(false)
    })
    it(`${name}: every section link still lands on a section, and none points at #news-adverse`, () => {
      for (const r of ROLES) {
        const off = forRole(forNews(c, false), r.id)
        const ids = new Set([...off.sections.map(s => s.id), GLOSSARY_ID])
        const anchors = linkTargets(off).filter(t => t.startsWith('#'))
        expect(anchors).not.toContain('#news-adverse')
        for (const t of anchors) expect(ids.has(t.slice(1)), `${t} for ${r.id}`).toBe(true)
      }
    })
  }
  it('keeps what is not about news: following, aliases, report late, partner access to company profiles', () => {
    const t = shownText(forNews(ADMIN_HELP, false))
    for (const x of ['Follow a company with the star. You can narrow the list to the companies you follow.', 'Add aliases, such as a short form of the name.',
      'Report late comes when a deal you receive has no report 5 business days after it was due', 'Turn on company profiles for partners', 'Switch company profiles for partners on']) expect(t).toContain(x.toLowerCase())
    expect(shownText(forNews(PARTNER_HELP, false))).toContain('follow a company with the star.')
  })
  it('leaves no section empty', () => {
    for (const c of [ADMIN_HELP, PARTNER_HELP]) for (const s of forNews(c, false).sections) expect((s.steps?.length ?? 0) + (s.points?.length ?? 0), s.id).toBeGreaterThan(0)
  })
  it('renders without it for every role while /me is unread (features null) and when news is false', () => {
    for (const features of [null, { companies: true, news: false }]) {
      for (const r of ROLES) {
        act(() => sessionStore.set({ features }))
        const { unmount } = renderView(r.shell as HelpShell, r.id)
        expect(screen.queryByRole('heading', { name: 'News and adverse media' })).toBeNull()
        expect(document.body.textContent, `${r.id}`).not.toMatch(WORDS)
        unmount()
      }
    }
  })
})

describe('help content with news on', () => {
  it('is the content as written', () => {
    expect(forNews(ADMIN_HELP, true)).toBe(ADMIN_HELP)
    expect(forNews(PARTNER_HELP, true)).toBe(PARTNER_HELP)
    expect(ADMIN_HELP.sections.find(s => s.id === 'news-adverse')!.title).toBe('News and adverse media')
    expect(shownText(ADMIN_HELP)).toContain('google news and gdelt')
    expect(shownText(PARTNER_HELP)).toContain('you see an adverse media item only after tao has reviewed it.')
  })
  it('renders the news section, the settings title and the glossary entry', () => {
    act(() => sessionStore.set({ features: { companies: true, news: true } }))
    renderView('admin', 'tao_admin')
    expect(screen.getByRole('heading', { name: 'News and adverse media' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Turn on the news feed and partner access' })).toBeTruthy()
    expect(screen.getByText(/Followed companies send you adverse media and negative news alerts\./)).toBeTruthy()
    expect(contentFor('admin')).toBe(ADMIN_HELP)
  })
})
