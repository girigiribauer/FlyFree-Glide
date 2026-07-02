import { For, Show } from 'solid-js'

import type { AccountInfo } from '../lib/accounts'
import { t } from '../lib/i18n'
import { CaretIcon, PersonIcon } from './Icons'
import styles from './UserMenu.module.css'

interface Props {
  currentUser: AccountInfo
  accounts: AccountInfo[]
  open: boolean
  onToggle: () => void
  onSwitchAccount: (did: string) => void
  onAddAccount: () => void
  onLogout: () => void
}

export default function UserMenu(props: Props) {
  return (
    <div class={styles.wrapper}>
      <button
        class={styles.button}
        type="button"
        aria-label={t('accountMenuAriaLabel')}
        onClick={props.onToggle}
      >
        <div class={styles.userIcon}>
          <Show when={props.currentUser.avatarUrl} fallback={<PersonIcon size={36} />}>
            {url => <img src={url()} alt="" class={styles.userIconImg} />}
          </Show>
        </div>
        <span class={styles.caret} classList={{ [styles.caretOpen]: props.open }}>
          <CaretIcon />
        </span>
      </button>
      <Show when={props.open}>
        <div class={styles.popup}>
          <Show when={props.accounts.length > 0}>
            <div class={styles.popupHeader}>{t('switchAccount')}</div>
            <hr class={styles.divider} />
            <For each={props.accounts}>
              {account => (
                <button
                  class={styles.item}
                  type="button"
                  onClick={() => props.onSwitchAccount(account.did)}
                >
                  <div class={styles.itemIcon}>
                    <Show when={account.avatarUrl} fallback={<PersonIcon size={18} />}>
                      {url => <img src={url()} alt="" class={styles.userIconImg} />}
                    </Show>
                  </div>
                  <span class={styles.itemLabel}>{account.handle}</span>
                </button>
              )}
            </For>
            <hr class={styles.divider} />
          </Show>
          <button class={styles.item} type="button" onClick={props.onAddAccount}>
            {t('addAccount')}
          </button>
          <button class={styles.item} type="button" onClick={props.onLogout}>
            {t('logout')}
          </button>
        </div>
      </Show>
    </div>
  )
}
