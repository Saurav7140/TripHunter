import { contextBridge, ipcRenderer } from 'electron';
import type {
  Booking,
  Itinerary,
  KeyStatus,
  SearchForm,
  SearchResult,
  TicketPart,
} from './flights';
import type {
  Channel,
  MonitorState,
  PersonaKey,
  PersonaPatch,
  PersonaStatus,
  Saved,
  SavedKind,
  SecretName,
  Settings,
} from './saved';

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
  testKey: (): Promise<KeyStatus> => ipcRenderer.invoke('key:test'),
  openSerpApi: (): Promise<void> => ipcRenderer.invoke('web:serpapi'),
  openLogs: (): Promise<void> => ipcRenderer.invoke('app:logs'),
  version: (): Promise<string> => ipcRenderer.invoke('app:version'),
  checkUpdate: (): Promise<{ version: string; inApp: boolean } | null> =>
    ipcRenderer.invoke('app:update'), // newer version, or null
  downloadUpdate: (): Promise<void> => ipcRenderer.invoke('app:download'),
  installUpdate: (): Promise<void> => ipcRenderer.invoke('app:install-update'), // quits on success
  dataFolder: (): Promise<string> => ipcRenderer.invoke('app:data-folder'),
  openData: (): Promise<void> => ipcRenderer.invoke('app:open-data'),
  exportData: (): Promise<boolean> => ipcRenderer.invoke('data:export'),
  // Adds saved searches from a backup and restores its settings; null if no file was chosen.
  importData: (): Promise<string | null> => ipcRenderer.invoke('data:import'),
  clearHistory: (): Promise<void> => ipcRenderer.invoke('data:clear-history'),
  // Restarts the app; the data is deleted as it starts.
  deleteAll: (): Promise<void> => ipcRenderer.invoke('data:delete-all'),

  saved: (): Promise<Saved[]> => ipcRenderer.invoke('saved:list'),
  // Saves a flight from the results on screen; costs no search.
  save: (
    form: SearchForm,
    kind: SavedKind,
    out: Itinerary,
    ret: Itinerary | null,
    currency: string | null, // the results' currency
    alert?: { budget: number | null }, // the bell: a price alert instead of Saved
  ): Promise<Saved> =>
    ipcRenderer.invoke('saved:add', form, kind, out, ret, currency, alert),
  // Finds the saved flight again, then loads its baggage and sellers.
  savedBooking: (id: string): Promise<Saved> =>
    ipcRenderer.invoke('saved:booking', id),
  bookSaved: (id: string, index: number, part: TicketPart): Promise<void> =>
    ipcRenderer.invoke('saved:book', id, index, part),
  // Return flights for a saved outbound; picking one makes it the pair.
  savedReturns: (id: string): Promise<SearchResult> =>
    ipcRenderer.invoke('saved:returns', id),
  pairSaved: (id: string, ret: Itinerary): Promise<Saved> =>
    ipcRenderer.invoke('saved:pair', id, ret),
  unpairSaved: (id: string): Promise<void> =>
    ipcRenderer.invoke('saved:unpair', id),
  updateSaved: (
    id: string,
    patch: { budget?: number | null; watch?: boolean; bookmarked?: boolean },
  ): Promise<Saved> => ipcRenderer.invoke('saved:update', id, patch),
  removeSaved: (id: string): Promise<void> =>
    ipcRenderer.invoke('saved:remove', id),
  check: (id: string): Promise<Saved> => ipcRenderer.invoke('saved:check', id),
  // Saved searches, alerts or the searches-left count changed in main (e.g. a background check).
  onChanged: (cb: () => void) => {
    const f = () => cb();
    ipcRenderer.on('data:changed', f);
    return () => void ipcRenderer.off('data:changed', f);
  },

  monitor: (): Promise<MonitorState> => ipcRenderer.invoke('monitor:state'),
  // Fields left out keep their saved values.
  saveMonitor: (s: Partial<Settings>): Promise<MonitorState> =>
    ipcRenderer.invoke('monitor:save', s),
  saveSecret: (name: SecretName, value: string): Promise<MonitorState> =>
    ipcRenderer.invoke('monitor:secret', name, value),
  testAlert: (channel: Channel): Promise<string> =>
    ipcRenderer.invoke('monitor:test', channel),
  runChecks: (): Promise<void> => ipcRenderer.invoke('monitor:run'),

  persona: (): Promise<PersonaStatus> => ipcRenderer.invoke('persona:status'),
  createPersona: (pin: string, pass: string): Promise<PersonaStatus> =>
    ipcRenderer.invoke('persona:create', { pin, pass }),
  unlockPersona: (
    key: { pin: string } | { pass: string },
  ): Promise<PersonaStatus> => ipcRenderer.invoke('persona:unlock', key),
  setPersonaPin: (pin: string): Promise<PersonaStatus> =>
    ipcRenderer.invoke('persona:pin', pin),
  lockPersona: (): Promise<void> => ipcRenderer.invoke('persona:lock'),
  savePersona: (patch: PersonaPatch): Promise<PersonaStatus> =>
    ipcRenderer.invoke('persona:save', patch),
  // Development builds only: replaces the vault with a made-up traveller.
  samplePersona: (): Promise<PersonaStatus> =>
    ipcRenderer.invoke('persona:sample'),
  reveal: (key: PersonaKey): Promise<string | null> =>
    ipcRenderer.invoke('persona:reveal', key),
  copyField: (key: PersonaKey): Promise<void> =>
    ipcRenderer.invoke('persona:copy', key),
  exportPersona: (): Promise<boolean> => ipcRenderer.invoke('persona:export'),
  importPersona: (pass: string): Promise<PersonaStatus | null> =>
    ipcRenderer.invoke('persona:import', pass),
  deletePersona: (): Promise<PersonaStatus> =>
    ipcRenderer.invoke('persona:delete'),
  // The vault locked itself (idle, window hidden, screen locked).
  onPersonaChanged: (cb: () => void) => {
    const f = () => cb();
    ipcRenderer.on('persona:changed', f);
    return () => void ipcRenderer.off('persona:changed', f);
  },
};
export type Api = typeof api;
contextBridge.exposeInMainWorld('triphunter', api);
