/**
 * @vitest-environment jsdom
 */
import { AxiosError, type AxiosAdapter } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axiosClient } from '../../../shared/services/axiosClient'
import { parseStatement } from '../services/statementService'

const originalAdapter = axiosClient.defaults.adapter

afterEach(() => {
  axiosClient.defaults.adapter = originalAdapter
  vi.useRealTimers()
})

describe('statement parse retries', () => {
  it.each(['network', 'gateway'])('does not retry a %s failure', async failure => {
    vi.useFakeTimers()
    const adapter = vi.fn<AxiosAdapter>(config => {
      const response =
        failure === 'gateway' ? { data: {}, status: 502, statusText: 'Bad Gateway', headers: {}, config } : undefined
      return Promise.reject(new AxiosError('Request failed', 'ERR_NETWORK', config, undefined, response))
    })
    axiosClient.defaults.adapter = adapter
    const result = parseStatement(new File(['%PDF-'], 'statement.pdf', { type: 'application/pdf' })).catch(
      (error: unknown) => error
    )

    await vi.runAllTimersAsync()
    expect(await result).toBeInstanceOf(AxiosError)
    expect(adapter).toHaveBeenCalledTimes(1)
  })

  it('continues retrying other requests', async () => {
    vi.useFakeTimers()
    const adapter = vi.fn<AxiosAdapter>(config =>
      Promise.reject(new AxiosError('Request failed', 'ERR_NETWORK', config))
    )
    axiosClient.defaults.adapter = adapter
    const result = axiosClient.get('/test').catch((error: unknown) => error)

    await vi.runAllTimersAsync()
    expect(await result).toBeInstanceOf(AxiosError)
    expect(adapter).toHaveBeenCalledTimes(4)
  })
})
