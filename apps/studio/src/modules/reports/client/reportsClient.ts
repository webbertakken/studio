import { type ApiResult, callApi, commandApi, jsonBody } from '../../../client/api'
import {
  newsOfReports,
  type ReportSent,
  reportTaken,
  type SeenReports,
  seenReports,
  type StarsGiven,
} from '../../../shared/reports/reportsApi'

export type ReportsClient = {
  readonly send: (report: ReportSent) => Promise<ApiResult<{ readonly id: string }>>
  readonly all: () => Promise<ApiResult<SeenReports>>
  readonly news: () => Promise<ApiResult<{ readonly news: number }>>
  readonly read: (asOf: string) => Promise<ApiResult<null>>
  readonly star: (number: number, stars: StarsGiven) => Promise<ApiResult<null>>
  /** Where the picture of a report is, or that of one of its answers, counted from 1. */
  readonly pictureUrl: (number: number, nth?: number) => string
}

export const reportsClient: ReportsClient = {
  send: (report) => callApi('/reports', reportTaken, { method: 'POST', ...jsonBody(report) }),
  all: () => callApi('/reports', seenReports),
  news: () => callApi('/reports/news', newsOfReports),
  read: (asOf) => commandApi('/reports/read', { method: 'POST', ...jsonBody({ asOf }) }),
  star: (number, stars) =>
    commandApi(`/reports/${number}/stars`, { method: 'POST', ...jsonBody(stars) }),
  pictureUrl: (number, nth) =>
    `/api/v1/reports/${number}/${nth === undefined ? '' : `answers/${nth}/`}picture`,
}
