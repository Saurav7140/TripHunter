import { contextBridge, ipcRenderer } from 'electron';
import type {
  Booking,
  KeyStatus,
  SearchForm,
  SearchResult,
  TicketPart,
} from './flights';

// The only API the UI gets; the SerpApi key and Persona data stay in the main process.
const api = {
  search: (form: SearchForm): Promise<SearchResult> =>
    ipcRenderer.invoke('flights:search', form),
  returns: (form: SearchForm, departureToken: string): Promise<SearchResult> =>
    ipcRenderer.invoke('flights:returns', form, departureToken),
  booking: (form: SearchForm, bookingToken: string): Promise<Booking | null> =>
    ipcRenderer.invoke('flights:booking', form, bookingToken),
  book: (
    bookingToken: string,
    index: number,
    part: TicketPart,
  ): Promise<void> =>
    ipcRenderer.invoke('flights:book', bookingToken, index, part),
  bagRules: (airline: string): Promise<void> =>
    ipcRenderer.invoke('web:bag-rules', airline),
  status: (): Promise<KeyStatus> => ipcRenderer.invoke('key:status'),
  saveKey: (key: string): Promise<KeyStatus> =>
    ipcRenderer.invoke('key:save', key),
  removeKey: (): Promise<void> => ipcRenderer.invoke('key:remove'),
};
export type Api = typeof api;
contextBridge.exposeInMainWorld('triphunter', api);
