import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api } from '../shared/types'

const call = (channel: string) => (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
const on = (channel: string) => (fn: (payload: any) => void) => {
  const listener = (_e: unknown, payload: unknown) => fn(payload)
  ipcRenderer.on(channel, listener)
  return () => void ipcRenderer.off(channel, listener)
}

const api: Api = {
  getState: call('getState'),
  getSettings: call('getSettings'),
  listModels: call('listModels'),
  saveSettings: call('saveSettings'),
  chat: call('chat'),
  cancelChat: call('cancelChat'),
  prepareAi: call('prepareAi'),
  aiStatus: call('aiStatus'),
  installModel: call('installModel'),
  onModelProgress: on('modelProgress'),
  putPart: call('putPart'),
  deletePart: call('deletePart'),
  voiceAccess: call('voiceAccess'),
  downloadVoice: call('downloadVoice'),
  openMicSettings: call('openMicSettings'),
  transcribe: call('transcribe'),
  onVoiceProgress: on('voiceProgress'),
  // The page never sees file paths; only the main process does, and it only opens models.
  openFile: (file: File) => ipcRenderer.invoke('openFile', webUtils.getPathForFile(file)),
  undo: call('undo'),
  redo: call('redo'),
  exportModel: call('exportModel'),
  onState: on('state'),
  onChat: on('chat'),
  onMenu: on('menu')
}
contextBridge.exposeInMainWorld('cad', api)
