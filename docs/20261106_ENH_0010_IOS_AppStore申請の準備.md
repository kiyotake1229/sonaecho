# App Store 申請の準備（プライバシーマニフェスト・暗号化の申告・状態バー・版数）（そなえ帳）

- 管理番号: #0010
- 種類: ENH（機能改善）
- 対象: iOSアプリ（IOS）
- 作成日: 2026-11-06
- 関連: #0011（ビルド確認とシミュレータでの確認）、#0016（スクリーンショットと引き渡し手順）

## 概要

岩崎さんが Xcode で Archive してそのまま申請できるよう、App Store の審査・アップロードで引っかかる点を先に片付けた。手元に Xcode が無いため、Xcode のプロジェクトファイルは CocoaPods に入っている xcodeproj（Ruby）で編集し、GitHub Actions のビルドで確かめた（#0011）。

## 対象ファイル

- `ios-app/ios/App/App/PrivacyInfo.xcprivacy`（新規）
- `ios-app/ios/App/App/Info.plist`
- `ios-app/ios/App/App.xcodeproj/project.pbxproj`
- `ios-app/package.json`・`package-lock.json`、`ios-app/ios/App/Podfile`・`Podfile.lock`（`@capacitor/status-bar` 7.0.6 を追加）
- `ios-app/capacitor.config.json`（StatusBar の設定）
- `index.html`（`APP_VER` を 1.2.0、`setStatusBar`、`applyTheme`・`openLight`・`closeLight`・起動時の状態バーの切り替え）

## 変更内容

- **プライバシーマニフェスト**（`PrivacyInfo.xcprivacy`）をアプリに入れた。トラッキングなし・トラッキング用のドメインなし・収集データなし。使っている「理由の申告が要るAPI」は2つ
  - UserDefaults（`CA92.1`: アプリ自身の設定の読み書き。`@capacitor/preferences` と Capacitor 本体が使う）
  - ファイルの日時（`C617.1`: アプリのコンテナ内のファイルの情報。`@capacitor/filesystem` が使う）
  - これが無いと、アップロード後に Apple から ITMS-91053（理由の申告が無い）の警告メールが来る
- **暗号化の申告**: `Info.plist` に `ITSAppUsesNonExemptEncryption = NO`。アップロードのたびに出る輸出コンプライアンスの質問が出なくなる（通信をしないので暗号化も使っていない）
- **言語**: `CFBundleDevelopmentRegion = ja`、`CFBundleLocalizations = [ja]`（共有シートや写真の許可の文言が日本語で出る）
- **版数**: Xcode の `MARKETING_VERSION` を 1.0 から **1.2.0** に、アプリ内の表示（`APP_VER`）も 1.2.0 にそろえた。ずれていると審査で「表示と違う」と言われうるため、#0011 でずれを検出して失敗にする
- **状態バー**: `@capacitor/status-bar` を追加。テーマに合わせて時計・電池の文字色を切り替える（ダーク → 白、ライト → 黒。ライト（懐中電灯）の白い画面では黒）。起動直後はネイティブの準備を待って 0.9 秒後にも合わせ直す。これまでは端末の設定に任せていたため、アプリだけダークにしたときに文字が見えにくかった
- 空の `packageReferences` を Xcode のプロジェクトから外した（Swift Package を使っていないのに空の項目があり、Xcode のバージョンによって警告が出るため）
- **Xcode 26 を使う**ことを決めた（Capacitor 7 は UIScene に対応していない。Apple は Xcode 27・iOS 27 SDK でビルドしたアプリは UIScene が無いと起動しないとしている）。ビルド確認は Xcode 26.6 に固定（#0011）。UIScene への対応（Capacitor 8 への更新など）は、Xcode 27 が申請に必須になる前（2027年春の予定）に行う

## 確認URL

| 環境 | URL |
|------|-----|
| ビルド確認（GitHub Actions） | https://github.com/kiyotake1229/sonaecho/actions/workflows/ios-build.yml |
| シミュレータでの確認 | https://github.com/kiyotake1229/sonaecho/actions/workflows/ios-sim-check.yml |
| 本番（GitHub Pages。サポートURL） | https://kiyotake1229.github.io/sonaecho/ |

確認した内容: 実機向け（Release・署名なし）のビルドで、できた App.app に `PrivacyInfo.xcprivacy` が入っていること、`ITSAppUsesNonExemptEncryption` が false、Bundle ID が `work.ltv.sonaecho`、版数が `APP_VER` と同じ 1.2.0、`CapacitorStatusBar` を含む8つのフレームワークが入っていることを自動で確認（2026-11-06 成功）。シミュレータで状態バーが LIGHT → DARK に切り替わることも確認（#0011）。実機での表示とアップロード時の警告の有無は未確認（岩崎さんの作業時に確認してもらう）。

## 作業概要と概算費用

| 項目 | 内容 | 工数 |
|------|------|------|
| 調査 | プライバシーマニフェストの決まり、Xcode 26/27 と UIScene、スクリーンショットの大きさ | 1.5h |
| 実装 | マニフェスト・Info.plist・プロジェクト・状態バー | 1.5h |
| テスト | GitHub Actions でのビルドとシミュレータでの確認 | 1h |
| 合計 | | 4h（0.5人日） |

外部費用: なし（申請には Apple Developer Program が必要。社内で手配）
