import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Settings } from '../shared/types'
import { PetChat } from './app/PetChat'
import { getApi } from './app/bridge'
import './styles/tokens.css'

function DesktopChat() {
  const [open, setOpen] = useState(true)
  const [settings, setSettings] = useState<Settings>()
  const api = getApi()
  useEffect(() => {
    let mounted = true
    const unsubscribeSettings = api.onPetSettings(setSettings)
    const unsubscribeVisibility = api.onDesktopChatVisibility(setOpen)
    void api.getSettings().then((next) => { if (mounted) setSettings(next) })
    return () => {
      mounted = false
      unsubscribeSettings()
      unsubscribeVisibility()
    }
  }, [api])

  if (!settings) return null
  const { petProfile } = settings
  const identity = JSON.stringify([petProfile.model, petProfile.signature, petProfile.name, petProfile.species,
    petProfile.persona, petProfile.tone, petProfile.catchphrase])
  return (
    <PetChat
      key={identity}
      open={open}
      petName={petProfile.name}
      settings={settings}
      onSettings={setSettings}
      readReplies={settings.petReadReplies}
      quiet={settings.petDoNotDisturb}
      onClose={() => {
        setOpen(false)
        void api.closeDesktopChat()
      }}
      onOpenModelSettings={() => void api.openDesktopChatSettings()}
      onAction={(action) => void api.playDesktopChatAction(action)}
    />
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('找不到桌宠聊天根节点')
createRoot(root).render(<DesktopChat />)
