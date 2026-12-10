import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataExportForm } from './DataExportSection'
const download=vi.hoisted(()=>vi.fn())
const list=vi.hoisted(()=>vi.fn())
vi.mock('../../data/repositories/account-export.repository',()=>({accountExportRepository:{download,clients:list}}))
vi.mock('../../app/data-backend-context',()=>({useDataBackend:()=>({clients:{list}})}))
const anchorClick=vi.fn()
const create=vi.fn(()=> 'blob:synthetic-archive'),revoke=vi.fn()
beforeEach(()=>{
 vi.clearAllMocks();vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(anchorClick);download.mockResolvedValue(new Blob(['synthetic archive']));list.mockResolvedValue([{id:'card',name:'Синтетический клиент',archived:true,historical:false}])
 vi.stubGlobal('URL',Object.assign(class extends URL {},{createObjectURL:create,revokeObjectURL:revoke}))
})
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})
function setup(role:'trainer'|'client',archive=true){
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}})
 const view=render(<QueryClientProvider client={client}><DataExportForm actorId="synthetic-actor" role={role}/></QueryClientProvider>)
 if(archive)fireEvent.click(screen.getByText('Фотографии и другие форматы'))
 return view
}
describe('self-service data export',()=>{
 it('defaults to one Excel file and starts its download without exposing archive folders',async()=>{
  setup('client',false)
  expect(screen.getByText('Фотографии и другие форматы').closest('details')).not.toHaveAttribute('open')
  const csv = screen.getByRole('button',{name:'Скачать CSV'})
  expect(csv).toHaveAttribute('aria-expanded','false')
  await userEvent.click(csv)
  expect(screen.getByRole('region',{name:'CSV для Hevy'})).toBeInTheDocument()
  expect(download).not.toHaveBeenCalled()
  await userEvent.click(csv)
  expect(screen.queryByRole('region',{name:'CSV для Hevy'})).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button',{name:'Скачать Excel'}))
  expect(await screen.findByRole('link',{name:'Скачать Excel ещё раз'})).toHaveAttribute('download','fit-data.xlsx')
  expect(download).toHaveBeenCalledExactlyOnceWith(undefined,'xlsx')
  expect(anchorClick).toHaveBeenCalledTimes(1)
  expect(list).not.toHaveBeenCalled()
 })
 it('retains the chosen Excel format during an explicit retry',async()=>{
  download.mockRejectedValueOnce(new Error('Не удалось подготовить файл Excel.'))
  setup('client',false);await userEvent.click(screen.getByRole('button',{name:'Скачать Excel'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось подготовить файл Excel.')
  expect(anchorClick).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button',{name:'Попробовать ещё раз'}))
  await screen.findByRole('link',{name:'Скачать Excel ещё раз'})
  expect(download).toHaveBeenNthCalledWith(2,undefined,'xlsx')
  expect(anchorClick).toHaveBeenCalledTimes(1)
 })

 it('prepares all athlete data then offers a real user-initiated download',async()=>{
  setup('client');const user=userEvent.setup()
  await user.click(screen.getByRole('button',{name:'Подготовить архив'}))
  expect(await screen.findByRole('link',{name:'Скачать архив'})).toHaveAttribute('download','fit-data.zip')
  expect(download).toHaveBeenCalledExactlyOnceWith(undefined,'zip');expect(list).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Клиент')).not.toBeInTheDocument()
 })
 it('selects an archived trainer client without dates or actor parameters',async()=>{
  setup('trainer');const user=userEvent.setup()
  await user.selectOptions(screen.getByLabelText('Что выгрузить'),'client')
  await screen.findByRole('option',{name:'Синтетический клиент · архив'})
  expect(screen.getByRole('button',{name:'Подготовить архив'})).toBeDisabled()
  await user.selectOptions(screen.getByLabelText('Клиент'),'card')
  await user.click(screen.getByRole('button',{name:'Подготовить архив'}))
  await screen.findByRole('link',{name:'Скачать архив'})
  expect(download).toHaveBeenCalledExactlyOnceWith('card','zip');expect(list).toHaveBeenCalledWith()
 })
 it('keeps failed or pending requests from looking complete and allows an explicit retry',async()=>{
  download.mockRejectedValueOnce(new Error('Не удалось подготовить полный архив.'))
  setup('client');const user=userEvent.setup();await user.click(screen.getByRole('button',{name:'Подготовить архив'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось подготовить полный архив.')
  expect(screen.queryByRole('link',{name:'Скачать архив'})).not.toBeInTheDocument()
  await user.click(screen.getByRole('button',{name:'Попробовать ещё раз'}));await screen.findByRole('link',{name:'Скачать архив'})
  expect(download).toHaveBeenCalledTimes(2)
 })
 it('revokes a previous archive when selection changes or the form unmounts',async()=>{
  const view=setup('trainer');const user=userEvent.setup();await user.click(screen.getByRole('button',{name:'Подготовить архив'}));await screen.findByRole('link',{name:'Скачать архив'})
  await user.selectOptions(screen.getByLabelText('Что выгрузить'),'client')
  expect(revoke).toHaveBeenCalledWith('blob:synthetic-archive');expect(screen.queryByRole('link',{name:'Скачать архив'})).not.toBeInTheDocument()
  view.unmount()
 })
 it('does not create a downloadable old-account file after unmounting a pending request',async()=>{
  let finish!:(b:Blob)=>void;download.mockReturnValue(new Promise<Blob>(resolve=>{finish=resolve}))
  const view=setup('client');await userEvent.click(screen.getByRole('button',{name:'Подготовить архив'}));expect(screen.getByRole('button',{name:'Готовим архив…'})).toBeDisabled();view.unmount()
  await act(async()=>{finish(new Blob(['late']));await Promise.resolve()})
  await waitFor(()=>expect(create).not.toHaveBeenCalled())
 })
})
