// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { api, apiBlob, isApiError, roleHeaders, type ApiError } from '../api'
import { KEY } from '../roles'

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

describe('apiBlob', () => {
  it('sends the role headers and returns the body as a Blob', async () => {
    localStorage.setItem(KEY, 'investor_viewer')
    const fetchMock = vi.fn(async () => new Response('png-bytes', { status: 200, headers: { 'content-type': 'image/png' } }))
    vi.stubGlobal('fetch', fetchMock)
    const blob = await apiBlob('/uploads/u1/pages/2.png')
    expect(await blob.text()).toBe('png-bytes')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url.endsWith('/uploads/u1/pages/2.png')).toBe(true)
    expect(init.headers).toEqual({ 'X-Role': 'investor_viewer', 'X-Partner': 'investor' })
  })
  it('throws with code and status on an error response', async () => {
    localStorage.setItem(KEY, 'tao_analyst')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'not_found', message: 'No page 9' }), { status: 404 })))
    await expect(apiBlob('/uploads/u1/pages/9.png')).rejects.toMatchObject({ code: 'not_found', status: 404, message: 'No page 9' })
  })
  it('keeps a 422 errors[] on the thrown error, and leaves it absent when the body has none', async () => {
    localStorage.setItem(KEY, 'tao_admin')
    const errors = [{ loc: ['body', 'rows', 2, 'amount'], msg: 'Input should be a valid number' }, { loc: ['body', 'rows', 5, 'period'], msg: 'Field required' }]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'invalid', message: 'Request is not valid', errors }), { status: 422 })))
    const thrown = await api('/uploads/u1/corrections', { method: 'POST', body: '{}' }).catch(e => e)
    expect(isApiError(thrown)).toBe(true)
    expect(thrown).toMatchObject({ code: 'invalid', status: 422, message: 'Request is not valid' })
    expect((thrown as ApiError).errors).toEqual(errors)

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'not_found', message: 'No upload' }), { status: 404 })))
    const plain = await api('/uploads/nope').catch(e => e) as object
    expect(isApiError(plain)).toBe(true)
    expect('errors' in plain).toBe(false)
  })
  it('falls back to http_<status> when the error body is not JSON, and ignores an errors value that is not an array', async () => {
    localStorage.setItem(KEY, 'tao_admin')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' })))
    await expect(api('/deals')).rejects.toMatchObject({ code: 'http_502', status: 502, message: 'Bad Gateway' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'invalid', message: 'x', errors: 'oops' }), { status: 422 })))
    const e = await api('/deals').catch(x => x) as object
    expect('errors' in e).toBe(false)
    expect(isApiError(new Error('plain'))).toBe(false)
  })
  it('roleHeaders has no X-Partner for TAO roles', () => {
    localStorage.setItem(KEY, 'tao_admin')
    expect(roleHeaders()).toEqual({ 'X-Role': 'tao_admin' })
  })
})
