import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Button, Card, FindingCard, SeverityPill, StatusPill, SkeletonBlock, StatePanel, UploadStatusPill, useToast, formatPeriod, type Severity,
} from '@/design/components'
import { usePageHeader } from '@/shell/header'
import { access, errorText, reviewApi } from './lib/api'
import { useLoad } from './lib/useLoad'
import { useMasterNames } from './lib/master'
import { DealLabelsContext, DealLabelsSettledContext, useDealLabelsLoad, useDealLabels } from './lib/dealLabels'
import { ruleTitle } from './lib/rules'
import { LINKS_RULE, findingBoxes, findingPointers, focusBox, getPointer } from './lib/provenance'
import { formatDateTime, formatMessage, pct, readableContext, reviewerContext, text } from './lib/format'
import type { AppUser, Correction, Extraction, Finding, LinkFailure, OverrideChoice, SourceLinks, Thread, ThreadAnchor, Upload, ValueEdit, ValueEditResult } from './lib/types'
import { PageCrop, PageViewer, type ViewerTarget } from './components/PageImage'
import { ExtractedValues } from './components/ExtractedValues'
import { CHOICES, NO_TARGET_REASON, OverrideDialog, PublishDialog, ReextractDialog, RejectDialog, SAVED_TOAST, SaveDialog, WriteEffect, draftLine } from './components/Dialogs'
import { hasTargets, isValueChoice, pointerLabel } from './lib/corrections'
import { isReissueFinding, reissueInfo } from './lib/reissue'
import { ReissueBanner } from './components/Reissue'
import { Activity } from './components/Activity'
import { FindingCountPills, OnHoldPill, QUEUE_PATH } from './QueuePage'
import { EditProvider, EditValueDialog, RevertDialog, type EditMode, type EditTarget } from './components/EditValue'
import { CorrectionDialog, CorrectionReview, CorrectionsCard, correctionPath } from './components/Corrections'
import { editsByPointer, fmtFor, plural, reviewEdits, type EditState } from './lib/edits'
import { CommentButton, CommentsProvider, ThreadPanel, type PanelTarget } from './components/Comments'
import { peopleFromThreads } from './lib/comments'
import './review.css'

const SEVERITIES: Severity[] = ['block', 'review', 'note']
const ACTIVE = ['received', 'extracting'] as const
export const POLL_MS = 2000

export default function ReviewPage() {
  const { uploadId = '' } = useParams()
  return access().tao ? <Review uploadId={uploadId} /> : <NoAccess />
}

function NoAccess() {
  usePageHeader({ title: 'Review report' })
  return <StatePanel kind="no-access" />
}

function Review({ uploadId }: { uploadId: string }) {
  const { admin, role } = access()
  const { toast } = useToast()
  const nav = useNavigate()
  const upload = useLoad(() => reviewApi.upload(uploadId), [uploadId])
  const findings = useLoad(() => reviewApi.findings(uploadId), [uploadId])
  const extraction = useLoad(() => reviewApi.extraction(uploadId), [uploadId])
  const audit = useLoad(() => reviewApi.audit(uploadId), [uploadId], admin)
  const { dealName, programName } = useMasterNames()
  // Tester decision 1: the deal's own row and column names. Undefined while loading or after a failure (the built-in
  // names show then, with no error). Only the Extracted values card waits for this request to settle, so a name is
  // never shown and then swapped; the header, the findings and the decision footer do not wait.
  const { names: labelNames, settled: labelsSettled } = useDealLabelsLoad(upload.data?.deal_slug)
  const replacesId = upload.data?.replaces_upload_id ?? null
  const replaced = useLoad(() => (replacesId ? reviewApi.upload(replacesId) : Promise.resolve(undefined)), [replacesId])
  // Wave B. A missing route (the API before wave B) reads as "no edits" rather than breaking the page.
  const edits = useLoad(() => reviewApi.edits(uploadId).catch(() => [] as ValueEdit[]), [uploadId])
  const published = upload.data?.status === 'published'
  const corrections = useLoad(() => (published ? reviewApi.uploadCorrections(uploadId).catch(() => [] as Correction[]) : Promise.resolve([] as Correction[])), [uploadId, published])
  const [params, setParams] = useSearchParams()
  const correctionId = params.get('correction')
  // Wave C comments (D7 b). The routes need a signed-in user: without one (demo mode, or 401 user_required) the page
  // shows the threads it can read and "Sign in as a user to comment" in place of the controls.
  const meLoad = useLoad(() => reviewApi.me().catch(() => null), [])
  const me = meLoad.data?.user ? { id: meLoad.data.user.id, name: meLoad.data.user.name } : null
  const threads = useLoad(() => reviewApi.threads(uploadId), [uploadId])
  const noUser = !meLoad.loading && (!me || (threads.error as { code?: string } | null)?.code === 'user_required')
  const userList = useLoad(() => reviewApi.taoUsers().catch(() => [] as AppUser[]), [me?.id], !!me)
  const [panel, setPanel] = useState<PanelTarget | null>(null)
  const threadParam = params.get('thread')
  // A ?thread=<id> link (a notification) opens that thread once. It is then taken out of the address, so a reload of
  // the threads (a comment on another value, a reply, resolve, edit) does not pull the panel back to it, and the same
  // link followed again opens it again.
  const appliedThread = useRef<string | null>(null)
  useEffect(() => {
    if (!threadParam) { appliedThread.current = null; return }
    if (appliedThread.current === threadParam) return
    const t = threads.data?.find(x => x.id === threadParam)
    if (!t) return
    appliedThread.current = threadParam
    setPanel({ kind: 'anchor', anchor: t.anchor })
    setParams(prev => { const n = new URLSearchParams(prev); n.delete('thread'); return n }, { replace: true })
  }, [threadParam, threads.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const openThread = useCallback((anchor: ThreadAnchor) => setPanel({ kind: 'anchor', anchor }), [])
  const commentsCtx = useMemo(() => ({ threads: threads.data, enabled: true, open: openThread }), [threads.data, openThread])
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [reverting, setReverting] = useState<{ target: EditTarget; state: EditState } | null>(null)
  const [correcting, setCorrecting] = useState<{ pointer: string | null } | null>(null)
  // Memoised so the Extracted values section (hundreds of cells) re-renders only when the edits or the mode change.
  const states = useMemo(() => editsByPointer(extraction.data, edits.data, corrections.data), [extraction.data, edits.data, corrections.data])
  const ud = upload.data
  const mode: EditMode = admin && (ud?.status === 'needs_review' || ud?.status === 'approved') ? 'edit'
    : admin && ud?.status === 'published' && !ud.replaced_by_upload_id ? 'correct' : 'read'
  const editCtx = useMemo(() => ({
    mode, states,
    onEdit: (t: EditTarget) => (mode === 'correct' ? setCorrecting({ pointer: t.pointer }) : setEditing(t)),
    onRevert: (target: EditTarget, state: EditState) => setReverting({ target, state }),
  }), [mode, states])

  const [viewer, setViewer] = useState<ViewerTarget | null>(null)
  const [override, setOverride] = useState<{ finding: Finding; choice: OverrideChoice } | null>(null)
  const [dialog, setDialog] = useState<'reject' | 'publish' | 'reextract' | 'save' | null>(null)
  const [releasing, setReleasing] = useState(false)

  const u = upload.data
  const list = findings.data ?? []
  const reissue = upload.data ? reissueInfo(upload.data, findings.data) : null
  const openBlocks = list.filter(f => f.severity === 'block' && f.status === 'open')
  const status = u?.status
  const reviewable = status === 'needs_review' || status === 'approved'
  const title = u ? `${dealName(u.deal_slug)} · ${formatPeriod(u.collection_period)}` : 'Review report'

  const refresh = () => Promise.all([upload.reload(), findings.reload(), extraction.reload(), edits.reload(), corrections.reload(), admin ? audit.reload() : Promise.resolve()])

  // While a (re-)extraction runs, poll the upload every 2 s; when it settles, reload everything else.
  const active = !!status && (ACTIVE as readonly string[]).includes(status)
  useEffect(() => {
    if (!active) return
    const h = setInterval(() => { upload.reload() }, POLL_MS)
    return () => clearInterval(h)
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps
  const [wasActive, setWasActive] = useState(false)
  useEffect(() => {
    if (active) setWasActive(true)
    else if (wasActive) { setWasActive(false); findings.reload(); extraction.reload(); if (admin) audit.reload() }
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  const threadN = threads.data?.length ?? 0
  usePageHeader({
    title: u ? dealName(u.deal_slug) : 'Review report',
    actions: u ? <Button onClick={() => setPanel({ kind: 'all' })} aria-label={`Comments (${threadN})`}>Comments ({threadN})</Button> : undefined,
    status: u ? <span className="rv-pills"><UploadStatusPill status={u.status} />{u.hold && <OnHoldPill />}</span> : undefined,
    subtitle: u ? `${programName(u.program_slug)} · ${u.file_name}` : undefined,
    crumbs: [{ label: 'TAO Admin' }, { label: 'Uploads', href: '/admin/uploads' }, { label: 'Approval queue', href: '/admin/uploads/queue' }, { label: title }],
  })

  if (upload.error && !u) {
    const nf = (upload.error as { status?: number }).status === 404
    return nf
      ? <StatePanel kind="not-found" title="Upload not found" message="No upload has this id. It may have been removed." actions={<Button as="link" to="/admin/uploads/queue">Back to the queue</Button>} />
      : <StatePanel kind="error" message={errorText(upload.error)} actions={<Button onClick={() => refresh()}>Retry</Button>} />
  }
  if (!u) return <div className="rv-page" aria-busy="true"><Card><SkeletonBlock lines={3} /></Card><Card><SkeletonBlock lines={6} /></Card><span className="ds-visually-hidden">Loading</span></div>

  const ex = extraction.data
  const settlement = ex ? getPointer(ex.deal, '/settlement_date') : undefined
  const pass = ex?.pass ?? ex?.meta?.pass
  const confidence = ex?.confidence ?? ex?.meta?.confidence
  const reread = ex?.meta?.pages_reread
  const pending = reviewEdits(edits.data)
  const editedValues = new Set(pending.map(e => e.pointer)).size
  const editedPages = new Map<number, number>()
  for (const s of states.values()) {
    const pg = s.current.source_page ?? ex?.sources?.[s.pointer]?.page
    if (typeof pg === 'number' && !s.current.correction_id) editedPages.set(pg, (editedPages.get(pg) ?? 0) + 1)
  }

  const onEditDone = (verb: 'edited' | 'reverted') => (r: ValueEditResult, t: EditTarget) => {
    setEditing(null); setReverting(null)
    upload.setData({ ...u, finding_counts: r.finding_counts })
    const b = r.finding_counts?.block ?? 0, rv = r.finding_counts?.review ?? 0
    toast({ tone: 'ok', title: `${t.label} ${verb}`, message: `Rules re-ran. ${b ? plural(b, 'block finding') + ' open' : 'No block findings open'}${rv ? `, ${plural(rv, 'review finding')} open` : ''}.` })
    findings.reload(); edits.reload(); upload.reload(); if (admin) audit.reload()
  }
  const onCorrected = (c: Correction) => { refresh(); toast({ tone: c.status === 'published' ? 'ok' : 'warn', title: c.status === 'published' ? `Published as version ${c.version}` : 'Correction waiting in the approval queue', message: title }) }

  const onOverrideDone = (next: Finding[], choice: OverrideChoice) => {
    const f = override!.finding
    findings.setData(next)
    setOverride(null)
    const stillBlocked = next.filter(x => x.severity === 'block' && x.status === 'open').length
    toast({ tone: 'ok', title: `${f.rule_id} resolved: ${CHOICES.find(c => c.id === choice)?.label}`,
      message: stillBlocked ? `Rules re-ran. ${stillBlocked} block finding${stillBlocked === 1 ? '' : 's'} still open.` : 'Rules re-ran. No block findings open.' })
    upload.reload(); extraction.reload(); if (admin) audit.reload()
  }
  const onDecision = (verb: 'published' | 'rejected' | 'reextract') => (next: Upload) => {
    upload.setData(next); setDialog(null)
    if (verb === 'published') toast({ tone: 'ok', title: 'Published to partner', message: title })
    if (verb === 'rejected') toast({ tone: 'warn', title: 'Report rejected', message: title })
    if (verb === 'reextract') toast({ tone: 'blue', title: 'Re-extraction queued', message: 'Findings refresh when the second pass finishes.' })
    refresh()
  }
  // Save for later (the action bar's Save… and the Publish pop-up's Save for later): the report is On hold and the
  // reviewer goes back to the Approval queue.
  const onSaved = (next: Upload) => {
    upload.setData(next); setDialog(null)
    toast({ tone: 'ok', title: SAVED_TOAST, message: title })
    nav(QUEUE_PATH)
  }
  const releaseHold = async () => {
    setReleasing(true)
    try {
      upload.setData(await reviewApi.releaseHold(uploadId))
      toast({ tone: 'ok', title: 'Hold released', message: title })
      if (admin) audit.reload()
    } catch (e) {
      toast({ tone: 'bad', title: 'The hold was not released', message: errorText(e) })
      upload.reload()
    } finally { setReleasing(false) }
  }
  // A thread came back from the API: merge it into the list, and reload the audit (comment entries are Reports).
  const onThread = (t: Thread) => {
    const cur = threads.data ?? []
    threads.setData(cur.some(x => x.id === t.id) ? cur.map(x => (x.id === t.id ? t : x)) : [...cur, t])
    if (admin) audit.reload()
  }
  const labelFor = (a: ThreadAnchor) => {
    if (a.finding_id) {
      const f = list.find(x => x.id === a.finding_id)
      const rule = f?.rule_id ?? a.rule_id
      return rule ? `${rule} ${ruleTitle(rule)}` : 'a finding'
    }
    return a.pointer ? pointerLabel(ex?.deal, a.pointer, labelNames) : 'a value'
  }
  const mentionUsers = (userList.data && userList.data.length > 0 ? userList.data : peopleFromThreads(threads.data)).filter(x => x.id !== me?.id)
  const openCrop = (f: Finding) => () => setViewer({ page: f.source_page!, boxes: findingBoxes(ex, findingPointers(f), f.source_page), tone: 'finding', caption: `${f.rule_id} · ${ruleTitle(f.rule_id)}` })

  // Open findings: the four choices (use ours / use report disabled when the finding has no targets).
  // Resolved use ours / use report: what publishing writes (or wrote).
  const cardActions = (f: Finding) => {
    const choice = f.resolution?.choice
    const comment = <CommentButton anchor={{ finding_id: f.id }} label={`${f.rule_id} ${ruleTitle(f.rule_id)}`} />
    if (f.status === 'overridden' && isValueChoice(choice) && hasTargets(f)) {
      return <><p className="rv-pending" data-testid="pending-correction"><b>{u.status === 'published' ? 'Published.' : 'Pending on publish.'}</b>{' '}
        <WriteEffect ex={ex} finding={f} choice={choice} done={u.status === 'published'} /></p>{comment}</>
    }
    if (!(admin && reviewable && f.status === 'open')) return comment
    // R12 on a corrected re-issue: accepting it as the replacement is the expected decision (Acknowledge + reason).
    if (reissue && isReissueFinding(f)) {
      return <>
        <Button size="sm" variant="primary" onClick={() => setOverride({ finding: f, choice: 'acknowledge' })} aria-label={`Accept as replacement for ${f.rule_id}`}>Accept as replacement</Button>
        <span className="rv-hint">Acknowledges the re-issue with a reason. To refuse it, use Reject below.</span>
        {comment}
      </>
    }
    const noTarget = !hasTargets(f)
    return <>{CHOICES.map(c => {
      const off = noTarget && isValueChoice(c.id)
      return <Button key={c.id} size="sm" disabled={off} title={off ? NO_TARGET_REASON : undefined} onClick={() => setOverride({ finding: f, choice: c.id })}
        aria-label={`${c.label} for ${f.rule_id}`}>{c.label}</Button>
    })}{noTarget && <span className="rv-hint">{NO_TARGET_REASON}</span>}{comment}</>
  }
  const goToFinding = (id: string) => {
    setDialog(null)
    requestAnimationFrame(() => {
      const card = document.getElementById(`finding-${id}-title`)?.closest('article') as HTMLElement | null
      if (!card) return
      card.setAttribute('tabindex', '-1')
      if (typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center' })
      card.focus()
    })
  }

  const suggestedPages = [...new Set(list.filter(f => f.status === 'open' && f.source_page != null).map(f => f.source_page!))].sort((a, b) => a - b)

  return (
    <DealLabelsContext.Provider value={labelNames}>
    <DealLabelsSettledContext.Provider value={labelsSettled}>
    <EditProvider value={editCtx}>
    <CommentsProvider value={commentsCtx}>
    <div className="rv-page">
      {u.hold && (
        <p className="rv-hold" role="note" aria-label="On hold" data-testid="hold-line">
          <span>On hold since {formatDateTime(u.hold.at)} by {u.hold.by_label}{u.hold.note ? <>: <q>{u.hold.note}</q></> : '.'}</span>
          {admin && <button type="button" className="rv-linkbtn" onClick={releaseHold} disabled={releasing}>Release hold</button>}
        </p>
      )}
      {correctionId && <CorrectionReview correctionId={correctionId} uploadId={uploadId} ex={ex} title={title} onOpen={setViewer} onChanged={refresh} />}
      {!correctionId && u.pending_correction_id && (
        <div className="rv-banner rv-banner--warn" role="note" aria-label="Correction waiting">
          <p><b>A correction of this report is waiting in the approval queue.</b> The current version stays live until a TAO Admin approves or rejects it.</p>
          <Link to={correctionPath(u.id, u.pending_correction_id)}>Open the correction</Link>
        </div>
      )}
      <ReissueBanner upload={u} dealName={dealName(u.deal_slug)} info={reissue} replacedPublishedAt={replaced.data?.published_at} />
      <Card aria-label="Report" title="Report" subtitle={`${u.file_name}${u.page_count ? ` · ${u.page_count} pages` : ''}`}>
        <dl className="rv-facts">
          <div><dt>Deal</dt><dd>{dealName(u.deal_slug)}<small>{programName(u.program_slug)}</small></dd></div>
          <div><dt>Collection period</dt><dd>{formatPeriod(u.collection_period)}{typeof settlement === 'string' && <small>settlement {settlement}</small>}</dd></div>
          <div><dt>Reporting period</dt><dd>{formatPeriod(u.reporting_period ?? ex?.meta?.reporting_period ?? null)}<small>page-header month</small></dd></div>
          <div><dt>Uploaded</dt><dd>{formatDateTime(u.uploaded_at)}<small>by {u.uploaded_by}</small></dd></div>
          <div><dt>Extraction</dt><dd>{pass ? `Pass ${pass}` : '—'}<small>{reread && reread.length ? `re-read page${reread.length === 1 ? '' : 's'} ${reread.join(', ')}` : ex?.meta?.template_id ?? ''}</small></dd></div>
          <div><dt>Confidence</dt><dd>{typeof confidence === 'number' ? pct(confidence) : '—'}<small>extraction</small></dd></div>
          <div><dt>Findings</dt><dd><FindingsFact findings={findings.data} counts={u.finding_counts} /></dd></div>
          {u.published_at && <div><dt>Published</dt><dd>{formatDateTime(u.published_at)}{u.published_version != null && <small data-testid="version">Version {u.published_version}</small>}</dd></div>}
          {editedValues > 0 && <div><dt>Edited values</dt><dd>{editedValues}<small>original kept</small></dd></div>}
          {u.reject_reason && <div><dt>Reject reason</dt><dd>{text(u.reject_reason)}</dd></div>}
        </dl>
        <SourceLinksLine links={ex?.meta?.source_links} finding={list.find(f => f.rule_id === LINKS_RULE)} onGoTo={goToFinding} />
      </Card>

      <Card title="Findings" subtitle={findings.data ? `${list.filter(f => f.status === 'open').length} open · ${list.filter(f => f.status !== 'open').length} resolved` : undefined}>
        {findings.error && !findings.data ? (
          <StatePanel kind="error" message={errorText(findings.error)} actions={<Button onClick={() => findings.reload()}>Retry</Button>} />
        ) : !findings.data ? (
          <div aria-busy="true"><SkeletonBlock lines={4} /><span className="ds-visually-hidden">Loading findings</span></div>
        ) : list.length === 0 ? (
          <p className="rv-allclear">No findings. Every rule passed for this extraction.</p>
        ) : SEVERITIES.map(sev => {
          const group = list.filter(f => f.severity === sev).sort((a, b) => Number(a.status !== 'open') - Number(b.status !== 'open') || a.rule_id.localeCompare(b.rule_id))
          if (group.length === 0) return null
          const openN = group.filter(f => f.status === 'open').length
          return (
            <section key={sev} className="rv-group" aria-label={`${sev} findings`}>
              <div className="rv-group__head"><SeverityPill severity={sev} count={group.length} size="sm" /><span className="rv-muted">{openN} open</span></div>
              {group.map(f => {
                const boxes = findingBoxes(ex, findingPointers(f), f.source_page)
                // R23 lists its failures as a table (below the message), not as raw JSON in the context list.
                const failures = f.rule_id === LINKS_RULE ? linkFailures(f) : null
                // Internal context keys (page_from, pointer) are not listed on the card.
                // A pointer key and R24's list of parts are named the way the Extracted values panel names them.
                const shown = { ...f, context: readableContext(reviewerContext(failures ? withoutFailures(f.context) : f.context), p => pointerLabel(ex?.deal, p, labelNames)) }
                return (
                  <FindingCard key={f.id} finding={{ ...shown, message: formatMessage(f.message) }} ruleTitle={ruleTitle(f.rule_id)}
                    actions={failures && failures.length > 0
                      ? <><LinkFailures ex={ex} failures={failures} total={ex?.meta?.source_links?.failed} onOpen={setViewer} />{cardActions(f)}</>
                      : cardActions(f)}
                    crop={f.source_page != null ? <>
                      <PageCrop uploadId={uploadId} page={f.source_page} boxes={boxes} focus={focusBox(ex, findingPointers(f), f.source_page, f.report_value)} onZoom={openCrop(f)} />
                      {/* No field of the finding has a box on this page: say so, so the bare page does not read as "no value". */}
                      {ex && boxes.length === 0 && <p className="rv-cropnote" data-testid="crop-note">{NOT_OUTLINED}</p>}
                    </> : undefined} />
                )
              })}
            </section>
          )
        })}
      </Card>

      {extraction.error && !ex ? (
        <Card title="Extracted values"><StatePanel kind="empty" title="No extraction yet" message={errorText(extraction.error)} /></Card>
      ) : ex && labelsSettled ? (
        <ExtractedValues ex={ex} onOpen={setViewer} />
      ) : (
        <Card title="Extracted values"><div aria-busy="true" data-testid="values-loading"><SkeletonBlock lines={6} /><span className="ds-visually-hidden">Loading extracted values</span></div></Card>
      )}

      {published && <CorrectionsCard upload={u} corrections={corrections.data ?? []} />}

      {admin && <Activity entries={audit.data ?? []} findings={list} loading={audit.loading} deal={ex?.deal} />}

      <Footer upload={u} admin={admin} openBlocks={openBlocks.length} edited={editedValues} onCorrect={mode === 'correct' ? () => setCorrecting({ pointer: null }) : undefined} onReextract={() => setDialog('reextract')} onSave={() => setDialog('save')} onReject={() => setDialog('reject')} onPublish={() => setDialog('publish')} />

      <ThreadPanel uploadId={uploadId} target={panel} threads={threads.data} me={noUser ? null : me} role={role} users={mentionUsers}
        currentVersion={u.published_version} labelFor={labelFor} onClose={() => setPanel(null)} onTarget={setPanel} onThread={onThread} loadError={threads.error} />
      <PageViewer uploadId={uploadId} target={viewer} pageCount={u.page_count} onClose={() => setViewer(null)} />
      {admin && <>
        <OverrideDialog uploadId={uploadId} finding={override?.finding ?? null} ex={ex} initialChoice={override?.choice ?? 'use_ours'} onClose={() => setOverride(null)} onDone={onOverrideDone} />
        <RejectDialog upload={u} open={dialog === 'reject'} title={title} onClose={() => setDialog(null)} onDone={onDecision('rejected')} />
        <PublishDialog upload={u} open={dialog === 'publish'} threadCount={threadN} title={title} dealName={dealName(u.deal_slug)} programName={programName(u.program_slug)} partner={partnersLabel(u)} findings={list} ex={ex} edits={pending} reissue={reissue} replacedPublishedAt={replaced.data?.published_at} onClose={() => setDialog(null)} onDone={onDecision('published')} onSaved={onSaved} onGoTo={goToFinding} />
        <SaveDialog upload={u} open={dialog === 'save'} onClose={() => setDialog(null)} onDone={onSaved} />
        <ReextractDialog upload={u} open={dialog === 'reextract'} suggested={suggestedPages} editedPages={editedPages} onClose={() => setDialog(null)} onDone={onDecision('reextract')} />
        {ex && <EditValueDialog uploadId={uploadId} title={title} ex={ex} findings={list} target={editing} state={editing ? states.get(editing.pointer) : undefined}
          onClose={() => setEditing(null)} onOpen={setViewer} onDone={onEditDone('edited')} />}
        {ex && <RevertDialog uploadId={uploadId} ex={ex} target={reverting?.target ?? null} state={reverting?.state} onClose={() => setReverting(null)} onDone={onEditDone('reverted')} />}
        {mode === 'correct' && <CorrectionDialog upload={u} open={!!correcting} title={title} initialPointer={correcting?.pointer} names={{ deal: dealName(u.deal_slug), program: programName(u.program_slug) }}
          data={{ ex, findings: list, edits: edits.data ?? [], corrections: corrections.data ?? [] }} onClose={() => setCorrecting(null)} onDone={onCorrected} />}
      </>}
    </div>
    </CommentsProvider>
    </EditProvider>
    </DealLabelsSettledContext.Provider>
    </DealLabelsContext.Provider>
  )
}

/** Rule R23 "Source links verified" (contracts/rules.yaml); the constant lives in lib/provenance. */
export { LINKS_RULE }
export const NOT_OUTLINED = 'Value is on this page, not outlined'
const n = (v: number) => v.toLocaleString('en-US')

/** One line from meta.source_links, as the extraction wrote it: "Source links: 480 of 480 verified", or the number
 * that failed as a link to the R23 finding, plus the number that could not be checked. Nothing for an extraction
 * from before wave F. Display only: no total is worked out here. */
export function SourceLinksLine({ links, finding, onGoTo }: { links?: SourceLinks; finding?: Finding; onGoTo: (id: string) => void }) {
  if (!links || typeof links.checked !== 'number') return null
  const failed = links.failed > 0
  const failedText = `${n(links.failed)} failed`
  return (
    <p className="rv-linksline" data-testid="source-links">
      <StatusPill tone={failed ? 'warn' : 'ok'} size="sm">{failed ? 'Check links' : 'Verified'}</StatusPill>
      <span>Source links: {n(links.verified)} of {n(links.checked)} verified{failed && <>, {finding
        ? <button type="button" className="rv-linkbtn" onClick={() => onGoTo(finding.id)} aria-label={`${failedText}: go to finding ${LINKS_RULE}`}>{failedText}</button>
        : failedText}</>}{links.not_verifiable > 0 && <>, {n(links.not_verifiable)} not verifiable</>}</span>
    </p>
  )
}

const isFailure = (x: unknown): x is LinkFailure => !!x && typeof x === 'object' && typeof (x as LinkFailure).pointer === 'string'
/** context.failures of an R23 finding; null when the finding carries no such list. */
export function linkFailures(f: Finding): LinkFailure[] | null {
  const list = f.context?.failures
  return Array.isArray(list) ? list.filter(isFailure) : null
}
function withoutFailures(ctx: Finding['context']) {
  if (!ctx) return ctx
  const { failures: _failures, ...rest } = ctx
  return rest
}

/** The failing source links of an R23 finding: which value, the page the link names, the stored value, what the
 * page read back, and the extraction's note. `total` is meta.source_links.failed (the rule lists the first few). */
export function LinkFailures({ ex, failures, total, onOpen }: { ex?: Extraction; failures: LinkFailure[]; total?: number; onOpen: (t: ViewerTarget) => void }) {
  const names = useDealLabels()
  const stored = (x: LinkFailure) => (typeof x.stored_value === 'number' ? fmtFor(ex?.deal, x.pointer)(x.stored_value) : text(x.stored_value))
  return (
    <div className="rv-failures rv-scroll" data-testid="link-failures">
      <table className="ds-table ds-table--compact" aria-label="Source links that failed">
        <thead><tr><th scope="col">Value</th><th scope="col">Page</th><th scope="col" className="ds-num">Stored value</th><th scope="col" className="ds-num">Read back</th><th scope="col">Note</th></tr></thead>
        <tbody>
          {failures.map(x => {
            const label = pointerLabel(ex?.deal, x.pointer, names)
            const src = ex?.sources?.[x.pointer]
            const box = src && src.page === x.page && Array.isArray(src.bbox) && src.bbox.length === 4 ? src.bbox : null
            return (
              <tr key={x.pointer}>
                <td>{label}</td>
                <td>{typeof x.page === 'number'
                  ? <button type="button" className="rv-srclink" aria-label={`p. ${x.page}: ${label}, open the page the link names`}
                      onClick={() => onOpen({ page: x.page as number, boxes: box ? [box] : [], tone: 'source', caption: `${label} · link not verified`, raw: src?.raw_text, outlined: 'where the link points' })}>
                      <span className="rv-srclink__chip">p. {x.page}</span></button>
                  : <span className="rv-muted">no page</span>}</td>
                <td className="ds-num">{stored(x)}</td>
                <td className="ds-num">{x.read_back == null || x.read_back === '' ? <span className="rv-muted">nothing read</span> : x.read_back}</td>
                <td>{text(x.note)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {typeof total === 'number' && total > failures.length && <p className="rv-hint">Showing {n(failures.length)} of {n(total)} failed links.</p>}
    </div>
  )
}

/** Open findings by severity plus the resolved count, from the findings list once loaded (finding_counts before). */
function FindingsFact({ findings, counts }: { findings?: Finding[]; counts: Upload['finding_counts'] }) {
  if (!findings) return <FindingCountPills counts={counts} />
  const open = (s: Severity) => findings.filter(f => f.severity === s && f.status === 'open').length
  const resolved = findings.filter(f => f.status !== 'open').length
  if (findings.length === 0) return <span className="rv-muted">None</span>
  return (
    <span className="rv-pills">
      {SEVERITIES.map(s => open(s) > 0 && <SeverityPill key={s} severity={s} count={open(s)} size="sm" />)}
      {resolved > 0 && <small>{resolved} resolved</small>}
      {resolved === 0 && SEVERITIES.every(s => open(s) === 0) && <span className="rv-muted">None open</span>}
    </span>
  )
}

const PARTNER_NAME: Record<string, string> = { investor: 'Investor', manager: 'Manager' }
/** "the Investor and Manager portals": every partner on the program's visibility list (partner_slugs). */
export function partnersLabel(u: Pick<Upload, 'partner_slug' | 'partner_slugs'>) {
  const names = (u.partner_slugs?.length ? u.partner_slugs : [u.partner_slug]).map(s => PARTNER_NAME[s] ?? s)
  if (names.length === 1) return `the ${names[0]} portal`
  return `the ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} portals`
}

function Footer({ upload: u, admin, openBlocks, edited, onCorrect, onReextract, onSave, onReject, onPublish }: {
  upload: Upload; admin: boolean; openBlocks: number; edited: number; onCorrect?: () => void; onReextract: () => void; onSave: () => void; onReject: () => void; onPublish: () => void
}) {
  const reason = useMemo(() => openBlocks > 0 ? `${openBlocks} block finding${openBlocks === 1 ? ' is' : 's are'} open. Resolve ${openBlocks === 1 ? 'it' : 'them'} before publishing.` : null, [openBlocks])
  let note: ReactNode
  if (u.status === 'received' || u.status === 'extracting') note = 'Extraction is running. This page refreshes every 2 seconds.'
  else if (u.replaced_by_upload_id) note = <>Replaced by a corrected re-issue; partners no longer see this report. <Link to={`/admin/uploads/queue/${u.replaced_by_upload_id}`}>Open the re-issue</Link></>
  else if (u.status === 'published') note = <>Published {formatDateTime(u.published_at)}{u.published_version != null && <> as version {u.published_version}</>}. Partners can see it. <Link to="/admin/reports">Reports library</Link></>
  else if (u.status === 'rejected') note = `Rejected${u.reject_reason ? `: ${u.reject_reason}` : ''}.`
  // failure_reason is on the upload for every TAO role; without it (older API) the usual cause stands in.
  else if (u.status === 'extraction_failed') {
    const why = u.failure_reason ? `Extraction failed: ${u.failure_reason}.` : 'Extraction failed: the report could not be read. A scanned or blank PDF is the usual cause.'
    note = `${why} Upload a readable PDF for the same deal and period${admin ? ', or reject this upload with a reason' : ''}.`
  }
  else if (!admin) note = 'Read only. Only a TAO admin can resolve findings, re-extract, reject or publish.'
  else note = reason ?? 'All block findings are resolved. Ready to publish.'

  const actionable = admin && (u.status === 'needs_review' || u.status === 'approved')
  // A draft outlives Release hold and a re-extract, so it is named here whether or not the report is on hold.
  const draft = u.status === 'needs_review' ? draftLine(u.draft) : null
  return (
    <div className="rv-footer" role="region" aria-label="Decision">
      {draft && <p className="rv-footer__draft" data-testid="draft-line">{draft}</p>}
      <span id="rv-publish-reason" className={'rv-footer__note' + (actionable && reason ? ' rv-footer__note--bad' : '')}>{note}
        {(u.status === 'needs_review' || u.status === 'approved') && edited > 0 && <StatusPill tone="blue" size="sm" data-testid="edited-count">{plural(edited, 'value')} edited</StatusPill>}</span>
      {actionable && <>
        <Button onClick={onReextract}>Re-extract pages…</Button>
        {u.status === 'needs_review' && <Button onClick={onSave}>Save…</Button>}
        <Button variant="danger" onClick={onReject}>Reject…</Button>
        <Button variant="primary" onClick={onPublish} disabled={openBlocks > 0} aria-describedby="rv-publish-reason">Publish to partner…</Button>
      </>}
      {admin && u.status === 'extraction_failed' && <Button variant="danger" onClick={onReject}>Reject…</Button>}
      {onCorrect && <Button onClick={onCorrect} disabled={!!u.pending_correction_id}>Correct a value…</Button>}
    </div>
  )
}
