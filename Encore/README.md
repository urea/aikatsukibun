# アイカツ！アンコール気分

通常版の `App/` をコピーした、アンコール用の独立したアプリです。

- アンコール版の公開先: https://aikatsu-encore-kibun.vercel.app/
- 通常版の公開先: https://aikatsukibun.vercel.app/

公開ドメインのページ閲覧数と訪問者数は、Vercelのプロジェクト「Analytics」で確認できます。曲を選び直す操作はページ閲覧に含めません。

- `videos.json`: アンコール用の動画ID一覧。
- `catalog.json`: 楽曲情報の正本。動画IDごとに `title`（楽曲）、`startSeconds` / `endSeconds`（元動画内の開始・終了秒）、`mode`（モード）、`difficulty`（難易度）、`idol`（アイドル）、`result`（成績）、`author`（投稿者名）、`authorHandle`（ハンドル）を管理します。
- 「アイドル活動！」（7:15〜8:51、1分36秒）と「君のEntrance」（7:31〜9:57、2分26秒）を登録済みです。楽曲位置・モード・難易度・アイドル・成績はユーザー指定、投稿者は動画情報で確認しています。
- PCでは再生画面と選曲一覧で楽曲情報を確認できます。幅899px以下では再生画面の詳細情報を非表示にし、選曲一覧で確認できます。検索は楽曲名・モード・難易度・アイドル・成績・投稿者にも対応しています。
- 投稿者名のリンクから、その投稿者のYouTube動画一覧を新しいタブで開けます。ハンドルがある既存動画も対象です。ハンドルのない新規動画は取得元のチャンネルURLを保存します。投稿者名からURLは推測せず、URLが分からない場合は名前のみを表示します。選曲ボタンと投稿者リンクは別の操作で、リンクを押しても再生は始まりません。
- 再生画面の共有アイコンから、選択中の曲のURLと `アイカツ！アンコール気分で「曲名☆3」を遊んだよ♪` 形式の文面をXの投稿画面へ渡します。☆の数字は登録された難易度を使い、不明の場合は省略します。APIキーは不要で、最後の投稿操作は利用者が行います。`?v=動画ID` を開くと、初期動画またはオンラインの共有一覧にある該当曲を、前回の選曲より優先して表示します。URLを開いただけでは自動再生しません。旧ローカル追加動画は共有対象に含めません。
- 再生画面と選曲一覧はAmazon Creators APIの共通の商品一覧を使い、PR表記と商品写真を横1段で表示します。再生画面は幅に応じて1〜4商品が並び、選曲画面を開き直すと先頭の商品が切り替わります。選曲一覧は1列で3曲目、2列で4曲目の後に広告枠を入れます。商品情報の期限切れや、表示できる画像がないときは検索リンクを表示します。クリック数は日別に匿名で集計し、アソシエイトの説明文はページ末尾にあります。
- 登録した楽曲位置で再生・再再生・シークします。進行表示は楽曲区間内の0:00〜曲の長さ。シーク後も終了位置を越えて再生しないようにします。
- 動画内のYouTube標準操作バーから、CCのオン・オフや字幕・画質設定を変更できます。標準バーで楽曲開始より前へ移動して再生した場合は、登録された開始位置に戻ります。
- 曲がない場合は「楽曲準備中」を表示し、YouTubeプレーヤーを読み込みません。
- 新規追加動画は共有DBの `encore_shared_videos` へ保存し、全利用者で共有します。YouTube動画本体は保存しません。
- 同じYouTube動画でも、開始・終了位置が異なる曲を個別に登録・選択できます。曲IDと元動画の`videoId`を分け、既存の11文字IDと共有URLは維持します。追加区間には`clip_`に32桁の小文字hexを続けた曲IDを使い、選曲・お気に入り・履歴・編集・X共有は曲ごと、YouTube再生・画像・外部リンクは元動画ごとに扱います。同じ元動画・開始位置（空欄と0:00は同じ）・終了位置の重複は登録できません。自動チャプター取得は行いません。
- 既存DBは`server/migrations/20261023_multiple_video_clips.sql`を適用します。既存行のID・JSON・登録日時を変更せず、曲IDと元動画の組合せ検証と、区間の重複を防ぐ一意インデックスを追加します。
- 履歴・お気に入り・設定・最終動画・曲名キャッシュ・共有一覧の表示用キャッシュは、`aikatsu_encore:` から始まるブラウザー保存キーを使います。従来のローカル追加動画も保持しますが、自動で公開しません。
- 通常版の楽曲・譜面・環境設定・保存データは引き継ぎません。

## ローカルで確認

このフォルダーで `npm.cmd ci` を実行後、`.env.local` にサーバー用 `DATABASE_URL` を設定し、プロジェクトルートで `npm.cmd run dev:encore -- --host 127.0.0.1 --port 18743 --strictPort` を実行します。確認URLは `http://127.0.0.1:18743/` です。ローカルでも同じ登録API・DBを使うため、テストは専用DBを使用してください。ポートを変更する場合は `D:\Archive\WEB_PORTS.md` と使用状況を確認してください。

ビルドはプロジェクトルートの `npm.cmd run build:encore`。公開用ファイルは `Encore/dist/` に出力されます。

### D1での試験移行

試験にはCloudflare WranglerのローカルD1を使います。プロジェクトルートで、既存ファイルと重ならない出力先と空のDBディレクトリを指定します。出力SQLには管理用のデータも含まれるため、Git管理外の `output/encore-db-backup/` に置きます。

```powershell
node Encore/tools/export-d1-seed.mjs --out output/encore-db-backup/d1-input.sql
$trialDb = 'output/encore-db-backup/d1-local'
npx.cmd wrangler d1 execute ENCORE_DB --config Encore/cloudflare/wrangler.trial.jsonc --local --persist-to $trialDb --file Encore/cloudflare/schema.sql
npx.cmd wrangler d1 execute ENCORE_DB --config Encore/cloudflare/wrangler.trial.jsonc --local --persist-to $trialDb --file output/encore-db-backup/d1-input.sql
npx.cmd wrangler dev --config Encore/cloudflare/wrangler.trial.jsonc --persist-to $trialDb --ip 127.0.0.1 --port 18745 --var ENCORE_D1_TOKEN:local-store-test --var ENCORE_D1_ADMIN_TOKEN:local-admin-test
```

別のPowerShellをプロジェクトルートで開き、試験アプリを起動します。管理ツールは同じ環境設定で実行できます。

```powershell
$env:ENCORE_VIDEO_STORE = 'd1'
$env:ENCORE_D1_URL = 'http://127.0.0.1:18745'
$env:ENCORE_D1_TOKEN = 'local-store-test'
$env:ENCORE_D1_ADMIN_TOKEN = 'local-admin-test'
$env:ENCORE_RATE_LIMIT_SALT = 'local-trial'
node Encore/tools/moderate-videos.mjs list
npm.cmd run dev:encore -- --host 127.0.0.1 --port 18743 --strictPort
```

クラウドで試す場合は試験専用のD1・Worker・Vercel Previewを用意し、Workerには追加・編集用と管理用で別々のシークレットを設定します。D1の一覧は標準でDBから配信します。専用の非公開Blobを使う場合だけ、Vercelと管理ツールの両方に `ENCORE_D1_PUBLICATION_BLOB=1` を指定します。Vercelでは `ENCORE_D1_BLOB_STORE_ID` とOIDC、管理ツールでは専用の `ENCORE_D1_BLOB_READ_WRITE_TOKEN` で接続します。

## 楽曲追加と公開

「選ぶ」の曲数横で「投稿順」と「曲名・難易度順」を切り替えられます。初期表示は新しく投稿された順です。曲名・難易度順は表示中の曲名を使って並べ、同じ曲では☆１から☆５、不明の「‐」は最後に表示します。自由入力の曲名にも対応し、同じ曲・難易度の動画は元の順序を保ちます。検索結果・お気に入り・履歴にも適用し、並び順はこのブラウザーに保存します。通常の並び順では、お気に入りは登録順、履歴は再生順を保ちます。

1. アンコールの動画を確認し、`videos.json` に動画IDを、`catalog.json` に対応する楽曲情報を登録します。開始・終了秒は動画全体の先頭から数えます。旧形式で追加済みの、区間指定がない動画は動画全体を再生します。
2. Vercelの `aikatsu-encore-kibun` プロジェクトは、Root Directory=`Encore`、Framework=Vite、Install Command=`npm ci`、Build Command=`npm run build`、Output Directory=`dist` で公開します。GitHubの `urea/aikatsukibun` と接続し、通常版とは別のプロジェクトで管理します。
3. 各Vercelプロジェクトの環境変数 `VITE_RELATED_SITE_URL` に相手の公開URLを設定します。アンコール版では `https://aikatsukibun.vercel.app/`、通常版では `https://aikatsu-encore-kibun.vercel.app/` を使います。未設定の間はリンクを表示しません。ローカル設定の例は `.env.example` にあります。
4. `main` への更新後、両プロジェクトのデプロイ結果と公開URLを確認します。アンコール版だけにアンコールの曲が表示されること、PC／スマホ表示、楽曲区間の再生、相互リンクでの往復を確認します。

画面の「動画を追加」では、YouTube URL・分類・楽曲名・モード・難易度・アイドル・成績が必須です。開始／終了時刻は任意で、開始が空欄なら動画の先頭、終了が空欄なら動画の最後まで再生します。両方空欄なら動画全体を再生します。投稿者の入力は不要です。追加時にURLからチャンネル名を自動取得し、チャンネルURLに `@ハンドル` が明示されている場合はハンドルも保存します。古いキャッシュに頼らず取得し、投稿者名を取得できない場合は入力を保持して再試行を案内します。既存の投稿者情報は保持します。時刻を指定する場合は `7:15` または `1:07:15` の形式で、終了を開始より後にします。動画から難易度を判別できない場合は `‐` を選択します。同じ元動画でも異なる楽曲区間は追加できます。同じ元動画・開始位置・終了位置の重複は登録せず、既存の情報を上書きしません。

省略した時刻は `startSeconds: null` / `endSeconds: null` として保存し、編集時は空欄に復元します。新規DBは `server/schema.sql`、既存DBは `server/migrations/20261012_optional_playback_bounds.sql` をトランザクションで適用します。この移行は時刻の制約だけを更新し、登録済みの動画データは変更しません。

楽曲名・アイドルは公式一覧の候補から選択できます。アイドルには「マイキャラ」もあります。どちらも「自由入力」を選ぶと入力欄が現れ、候補にない名称をそのまま保存できます。候補データは `registration-options.js` にまとめ、[公式アイドル一覧](https://dcd.aikatsu.com/encore/idol/)と公式楽曲リストの[第1弾](https://dcd.aikatsu.com/encore/pdf/music-list.pdf)・[第2弾](https://dcd.aikatsu.com/encore/pdf/music-list02.pdf)から登録しています。配信開始日にかかわらず全曲を選択できます。

モードは4種類と、不明な場合の「-」から選択します。「-」も追加・編集時に保存でき、選曲一覧とPC再生画面に同じ値を表示します。未選択のままの保存はできません。

難易度は「☆１　かんたん」「☆２　ふつう」「☆３　むずかしい」「☆４　すごくむずかしい」「☆５　とてもむずかしい」の5段階と、動画から判別できない場合の「‐」から選択します。追加・編集画面、選曲一覧、PC再生画面で同じ表記を使用します。従来の保存値（`-`・名称）は維持し、既存動画も編集時に正しく選択されます。

成績は「クリア」（フルコンボせずにクリア）、「フルコンボ」（フルコンボでクリア）、「オールパーフェクト」（すべてパーフェクトでクリア）から選択します。新規登録した楽曲情報はオンラインの共有一覧へ保存され、別の端末でも区間再生と選曲一覧に反映されます。お気に入りへの追加は登録した端末だけです。旧形式のローカル追加動画も保持します。

分類は「アイカツE」（アイカツ！アンコール）、「その他アイカツ」（旧作やアニメ・関連MVなど）、「その他の動画」（アイカツシリーズ以外）の3種類です。ボタン操作の「プレイ可」「視聴のみ」も追加・編集時に選べます。どちらの情報も選曲一覧とPCの再生画面で確認できます。

追加・編集時に「動画の向き」で「縦動画」を指定すると、スマホを縦に持ったときに映像を大きく表示します。指定は動画情報として共有し、未指定の動画は標準表示になります。

「選ぶ」の表示切り替えで、表示する分類を一つ選べます。初期選択は「アイカツE」です。選択は一覧と検索結果に反映し、このブラウザーに保存します。設定の「おまかせの対象」では、すべての分類または一つの分類を選べます。選んだ範囲の「視聴のみ」の動画も候補に入り、設定はこのブラウザーに保存します。

「選ぶ」の各動画にある「編集」から、分類・楽曲名・開始／終了時刻・モード・難易度・アイドル・成績を修正できます。初期登録の「アイドル活動！」「君のEntrance」も共有動画として編集できます。共有動画はログインなしで誰でも編集でき、保存後は全利用者に反映されます。YouTube URLと取得済みの投稿者は変更できません。静的カタログは通信失敗時などの初期情報として残し、共有一覧に保存された編集内容を優先します。従来のローカル追加動画はそのブラウザー内だけで編集し、共有一覧へ自動公開しません。

編集時は読込時点のrevisionを送信し、ほかの利用者が先に変更していた場合は保存を拒否して入力を残します。「最新の情報を読み直す」で入力を最新の内容に置き換え、再確認して保存できます。revisionはDBのJSON内容から算出するため、テーブルの変更は不要です。

通常の選曲一覧はD1の公開データをVercel CDNで5分間共有キャッシュし、読み取った時刻を表示します。同じタブで20秒以内に開き直した場合も取得済みの一覧を使います。「最新に更新」と運用チェックは共有キャッシュを通さずDBから直接取得します。取得失敗時に画面にエラーと利用中の一覧の日時を表示します。

公開URLを維持して静的アセットをCloudflareから配信するには、Vercelのビルド時に `ENCORE_ASSET_BASE_URL` を指定します。対応するビルドの `Encore/dist/assets` を `node Encore/tools/stage-static-assets.mjs` で準備し、`npx wrangler deploy --config Encore/cloudflare/wrangler.assets.jsonc` で配置します。外部配信に同じハッシュのファイルがないときは、Vercelに含まれるビルドのファイルから読み込みます。

追加・編集の保存結果はそのタブにすぐ表示します。他の利用者には、取り下げや分類変更も含めてキャッシュの更新時に反映されます。BlobやR2を有効にした構成では保存後に公開用JSONも更新し、失敗時は画面または管理ツールで知らせます。外部保存用の一覧を再生成するには `node Encore/tools/publish-publication.mjs` を実行します。

R2でも公開する場合は、D1 Workerに専用バケットを `ENCORE_PUBLICATION` としてバインドし、Vercelと管理ツールで `ENCORE_D1_PUBLICATION_MIRROR=r2` を設定します。公開には `encore-publication.json` だけを保存するバケットと、Vercelからの取得を許可するCORS設定が必要です。発行と読み出しを確認してから `VITE_ENCORE_PUBLICATION_URL` を設定します。未設定時や外部一覧の取得失敗時は既存の一覧を使います。

## 共有APIの設定

- D1を使う環境では、Vercelのサーバー用に `ENCORE_VIDEO_STORE=d1`、`ENCORE_D1_URL`、`ENCORE_D1_TOKEN`、`ENCORE_RATE_LIMIT_SALT` を設定します。Blobを有効にした場合だけ `ENCORE_D1_BLOB_STORE_ID` と `ENCORE_D1_BLOB_PATHNAME` を使います。移行元のNeonを使う環境は `DATABASE_URL` で接続します。いずれも `VITE_` を付けず、Gitやフロントのビルドへ含めません。
- D1の初回セットアップは `cloudflare/schema.sql`、Neonのスキーマは `server/schema.sql` です。通常版と独立したアンコール専用のテーブルを使います。
- `GET /api/videos?includeMisc=1&classification=series` は全分類の公開登録とプレイ可否を返します。`classification=series` を省略した一覧は旧版向けの表示を維持します。`POST /api/videos` は分類・プレイ可否を含む登録入力を受け取ります。旧版クライアントで省略した項目は編集時に保存値を保持します。投稿者情報はサーバー側で取得し、入力内容を再検証します。重複はDBの一意制約でも拒否し、既存データを上書きしません。
- `PATCH /api/videos` はフォーム入力と `id`・`revision` を受け取り、既存の共有動画だけを更新します。投稿者を保持し、DBの単一UPDATEでrevisionを照合します。入力・同一サイトからの送信・サイズ・頻度の制限は登録時と同様に適用します。
- 登録APIは匿名利用できます。JSONのサイズ制限・同一端末からの短時間の大量登録を制限します。保存する識別子はハッシュ化し、IPアドレスをそのまま保存しません。
- 一覧はアプリ起動時と選曲画面を開くたびに更新します。取得に失敗した場合は手元の一覧を表示し、再読み込みを案内します。登録失敗時は入力を保持し、成功扱いでローカル保存しません。

## 管理者による取り下げ・復元

取り下げと復元は、`Encore/.env.local` に管理用の接続設定を持つ管理者がリポジトリのルートで操作します。D1では `ENCORE_D1_ADMIN_TOKEN` と、公開一覧を再生成するためのD1用Blob設定も使います。

```powershell
node Encore/tools/moderate-videos.mjs list
node Encore/tools/moderate-videos.mjs hide "https://www.youtube.com/watch?v=対象の動画ID"
node Encore/tools/moderate-videos.mjs hide "https://www.youtube.com/watch?v=対象の動画ID" --apply
node Encore/tools/moderate-videos.mjs restore "https://www.youtube.com/watch?v=対象の動画ID"
node Encore/tools/moderate-videos.mjs restore "https://www.youtube.com/watch?v=対象の動画ID" --apply
node Encore/tools/moderate-videos.mjs misc <登録ID> --apply
node Encore/tools/moderate-videos.mjs misc <登録ID> --restore-withdrawn --apply
node Encore/tools/moderate-videos.mjs classify <登録ID> other watch --apply
```

- `--apply` を付けない取り下げ・復元は対象確認だけです。動画のURLと対象曲を確認してから適用してください。
- `misc` は登録IDで指定した1件を「その他の動画」に変更します。取り下げ済みの登録も公開一覧へ戻すときは `--restore-withdrawn` を付けます。いずれも `--apply` を省略するとプレビューになります。
- `classify` は公開中の登録1件に対して、分類（`encore`、`other`、`misc`）とプレイ可否（`playable`、`watch`、`unchanged`）を指定します。
- 元のYouTube動画を単位とし、同じ動画から登録した曲をまとめて取り下げます。YouTubeの動画本体・登録内容・曲ID・登録日時は保持します。取り下げ中は共有一覧、再生用の共有リンク、お気に入り・履歴の表示から外れ、同じ元動画の新規登録も止まります。復元後は同じ曲IDで表示されます。
- 反映はアプリが次に一覧を取得した時点です。すでに再生中の端末を遠隔で停止することはできません。オフラインの端末には再接続まで直近の取得内容が残る場合があります。
- DBのスキーマ変更は不要です。取り下げ状態は既存データの `withdrawnAt` だけで管理します。本番での初回適用は、公開先の `GET /api/videos` が `withdrawnIds` を返す版に更新されてから行ってください。取り下げ済みのデータがある状態で、対応前の版に戻すと再表示されるため、対応済みの版を使ってください。

## 選曲画面の集計

`cloudflare/wrangler.metrics.jsonc` のD1 IDを本番用に差し替えた構成を使います。再デプロイ時も `TOTALS` のバインド、SQLite版 `LibraryTotals` のマイグレーションと既存のYouTube用シークレットを維持してください。初期構築時のD1テーブル定義は `cloudflare/metrics.sql` と `cloudflare/youtube-dates.sql` にあります。

アクセスと再生はPOSTごとにD1へ記録します。GETは全利用者が同じDurable Objectを参照し、前回の成功から15分以上経過した最初の閲覧時に全曲を再集計します。D1障害時は保存日時付きの集計を返し、再試行を5分間抑えます。記録に失敗したイベントは再送しません。YouTube公開日の更新確認は閲覧時に最短5分間隔で行います。
