import { beforeEach, describe, expect, it, vi } from 'vitest'
import { accountExportRepository } from './account-export.repository'
const transport=vi.hoisted(()=>vi.fn())
const request=vi.hoisted(()=>vi.fn())
const options=vi.hoisted(()=>vi.fn())
vi.mock('../yandex-app-session-transport',()=>({yandexAppSessionTransport:transport}))
vi.mock('../queries/account-export.queries',()=>({requestAccountArchive:request,requestExportClients:options}))
beforeEach(()=>{vi.clearAllMocks();transport.mockReturnValue({apiBaseUrl:'https://synthetic.test/api',sessionToken:'synthetic'})})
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
