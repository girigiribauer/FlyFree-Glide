import { t } from '../lib/i18n'
import styles from './OfflineScreen.module.css'

export default function OfflineScreen() {
  return (
    <div class={styles.container}>
      <img src="/logo.png" width={226} height={73} alt="FlyFree Glide" />
      <p class={styles.message}>{t('offlineMessage')}</p>
    </div>
  )
}
