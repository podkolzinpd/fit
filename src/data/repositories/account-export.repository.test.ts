import { createHash, webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountExportRepository } from './account-export.repository'
const transport=vi.hoisted(()=>vi.fn())
const request=vi.hoisted(()=>vi.fn())
const snapshotRequest=vi.hoisted(()=>vi.fn())
const options=vi.hoisted(()=>vi.fn())
vi.mock('../yandex-app-session-transport',()=>({yandexAppSessionTransport:transport}))
vi.mock('../queries/account-export.queries',()=>({requestAccountArchive:request,requestAccountSnapshot:snapshotRequest,requestExportClients:options}))
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal('crypto',webcrypto);transport.mockReturnValue({apiBaseUrl:'https://synthetic.test/api',sessionToken:'synthetic'})})
describe('account export transport',()=>{
 it('binds only the existing session and selected client, not an actor supplied by UI',async()=>{
  request.mockResolvedValue(new Response(new Uint8Array([80,75,3,4,0]),{headers:{'content-type':'application/zip'}}))
  const blob=await accountExportRepository.download('card')
  expect(blob.size).toBe(5);expect(request).toHaveBeenCalledExactlyOnceWith('https://synthetic.test/api','synthetic','card','zip')
 })
 it('downloads one Excel workbook using the same session and selected card',async()=>{
  request.mockResolvedValue(new Response(new Uint8Array([80,75,3,4,0]),{headers:{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}}))
  expect((await accountExportRepository.download('card','xlsx')).size).toBe(5)
  expect(request).toHaveBeenCalledExactlyOnceWith('https://synthetic.test/api','synthetic','card','xlsx')
  request.mockResolvedValue(new Response('html',{headers:{'content-type':'application/zip'}}))
  await expect(accountExportRepository.download('card','xlsx')).rejects.toThrow('не вернул файл Excel')
 })
 it('validates archived and disconnected-history options without widening the session',async()=>{
  const clients=[{id:'10000000-0000-4000-8000-000000000001',name:'Синтетическая история',archived:true,historical:true}]
  options.mockResolvedValue(Response.json({clients}));expect(await accountExportRepository.clients()).toEqual(clients)
  options.mockResolvedValue(Response.json({clients:[{id:'bad'}]}));await expect(accountExportRepository.clients()).rejects.toThrow('неполный')
 })
 it('requires an active session before starting a download',async()=>{
  transport.mockReturnValue(null);await expect(accountExportRepository.download()).rejects.toThrow('Войдите');expect(request).not.toHaveBeenCalled()
 })
 it.each([401,403,503])('does not turn HTTP%s into a file',async(status)=>{
  request.mockResolvedValue(new Response('private error',{status}));await expect(accountExportRepository.download()).rejects.toThrow();
 })
 it('rejects HTML and incomplete ZIP responses even with status200',async()=>{
  request.mockResolvedValueOnce(new Response('<html/>',{headers:{'content-type':'text/html'}}));await expect(accountExportRepository.download()).rejects.toThrow('не вернул архив')
  request.mockResolvedValueOnce(new Response('broken',{headers:{'content-type':'application/zip'}}));await expect(accountExportRepository.download()).rejects.toThrow('не полностью')
 })
})

afterEach(()=>vi.unstubAllGlobals())
describe('direct in-memory snapshot for single Hevy CSV',()=>{
 const raw={format:'fit-account-data-v1',role:'client',exportedAt:'2026-12-08T10:00:00Z',timezone:'Europe/Moscow',clientId:null,limitations:[],datasets:{workouts:[],workout_exercises:[],workout_sets:[]},counts:{workouts:0,workout_exercises:0,workout_sets:0}}
 it('retains the exact UTF8 source checksum and actor/card binding without a ZIP request',async()=>{
  const text=JSON.stringify(raw), id='11111111-1111-4111-8111-111111111111'
  snapshotRequest.mockResolvedValue(new Response(text,{headers:{'content-type':'application/json;charset=utf-8'}}))
  const data=await accountExportRepository.readSnapshot(id)
  expect(snapshotRequest).toHaveBeenCalledExactlyOnceWith('https://synthetic.test/api','synthetic',id)
  expect(data.snapshot).toEqual(raw)
  expect(data.sourceFile).toEqual({bytes:Buffer.byteLength(text),sha256:createHash('sha256').update(text).digest('hex')})
  expect(request).not.toHaveBeenCalled()
 })
 it.each([401,403,503])('does not convert HTTP%s into a source file',async(status)=>{
  snapshotRequest.mockResolvedValue(new Response('private error',{status}))
  await expect(accountExportRepository.readSnapshot()).rejects.toThrow()
 })
 it('rejects invalid UTF8, broken snapshot metadata and unexpected content type',async()=>{
  snapshotRequest.mockResolvedValueOnce(new Response(new Uint8Array([255]),{headers:{'content-type':'application/json'}}))
  await expect(accountExportRepository.readSnapshot()).rejects.toThrow('целую историю')
  snapshotRequest.mockResolvedValueOnce(Response.json({...raw,format:'unknown'}))
  await expect(accountExportRepository.readSnapshot()).rejects.toThrow('неполные данные')
  snapshotRequest.mockResolvedValueOnce(new Response('not json',{headers:{'content-type':'application/zip'}}))
  await expect(accountExportRepository.readSnapshot()).rejects.toThrow('прочитать данные Fit')
 })
 it('requires the current account session before reading history',async()=>{
  transport.mockReturnValue(null)
  await expect(accountExportRepository.readSnapshot()).rejects.toThrow('Войдите')
  expect(snapshotRequest).not.toHaveBeenCalled()
 })
})
