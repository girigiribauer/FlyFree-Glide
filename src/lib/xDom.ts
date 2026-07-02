// x.com の DOM 構造に依存するセレクタ。UI 変更時はここを直す。
export const X_SEL = {
  modal: '[aria-modal="true"]',
  tweetTextarea: '[data-testid="tweetTextarea_0"]',
  fileInput: '[data-testid="fileInput"]',
  fileInputFallback: 'input[type="file"]',
  // ALT 編集（SPA ルート遷移。実機記録で確定）
  altTextWrapper: '[data-testid="altTextWrapper"]',
  altTextInput: '[data-testid="altTextInput"]',
  endEditingButton: '[data-testid="endEditingButton"]',
  appBarBack: '[data-testid="app-bar-back"]',
  // 「次の画像」ナビは testid が無いので CSS では取らない。injector の altNextImageButton() が
  // endEditingButton(Save) の直前ボタンとして構造的に特定する（言語非依存）。
} as const
