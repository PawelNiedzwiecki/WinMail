import { Menu, Tray, nativeImage } from 'electron'

export interface TrayActions {
  open: () => void
  checkMail: () => void
  quit: () => void
}

/**
 * WinMail's icon in the notification area while it runs in the background (Windows): a click opens the window, the
 * menu has Open, Check for new mail and Quit. Quit really quits.
 */
export function createTray(icon: string, actions: TrayActions): Tray {
  const tray = new Tray(nativeImage.createFromPath(icon))
  tray.setToolTip('WinMail')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open WinMail', click: actions.open },
      { label: 'Check for New Mail', click: actions.checkMail },
      { type: 'separator' },
      { label: 'Quit WinMail', click: actions.quit }
    ])
  )
  tray.on('click', actions.open)
  return tray
}
