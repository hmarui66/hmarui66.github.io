---
title: "読書メモ『Just Use Postgres!』"
date: 2026-12-05
description: "Just Use Postgres! を読んだ所感や読書メモ"
tags: ["database", "reading"]
---

『Just Use Postgres!』を読んだ。

https://book.mynavi.jp/ec/products/detail/id=153264

原著に興味を惹かれていたものの、なかなか手を出せてなかった。AI 時代であっても、まだまだ翻訳本のありがたみを感じる。
同僚にオススメしたり読書会をする時に翻訳本があると気が楽というのも、結構大きい。自分の周辺では今でもチームワークが必要な領域が残っていて、知識を揃えるために書籍は有用。

内容としては、

- すでに知っていたこと
- 存在だけは知っていて、詳細は分かってなかったこと
- 全く知らなかったこと

が、6:3:1くらいで散りばめられていた(どう要素分解するかによるので、あくまで肌感覚として)。

「すでに知っていたこと」が書かれている箇所も、しっかり読みながら気になった箇所をチャッピーと深掘りして、知識が深まった。例を挙げると、実行プラン周りや CTE 、ウィンドウ関数、JSON あたり。

「存在だけは知っていて、詳細は分かってなかったこと」は、全文検索、pgvector、時系列データ、地理空間データなど。特に全文検索が拡張無しの組み込み機能でかなりサポートされていることは印象的だった。

「全く知らなかったこと」は、章や節レベルではあまり無かったが、例えば GIN や GiST の構造や全文検索のための組み込みのトークン化&正規化処理、時系列データのためのテーブル設計(基本 PK いらないとか)、組み込みの幾何データ型とそれらを使った演算、psql で接続した際の NOTIFY メッセージの表示タイミングなど。
…書き上げてみると、知らなかったこと結構多かった。

軽く目を通して個々のユースケースや技術要素へのインデックスを頭の中に作るだけでも、AI やチームメイトとやり取りする知識的な土台となりそうと感じた。

全体に対する感想文としてはここまで。

---

以下は、読みながら取ったメモ。

記事にするにあたって多少整理はしたものの、個人用メモ+αの内容なのでまとまりなく、間違いを含む可能性もある。

※自分が読んだのは日本語版の初版

## 2章 RDBMS の標準機能

マルチテナント型 EC プラットフォームを設計するという題材を元に PostgreSQL の標準機能を説明している章で、Web アプリケーションの背後で実行される SQL を示しつつ PostgreSQL の内部的な動作にもサラッと触れられていて良い(バキューム、MVCC など)。

最初出てくるテーブル定義の制約がスカスカで、翻訳者の一人であるそーだいさんに怒られそうだなーと思いつつ眺めていたら、その後に制約を説明しつつ追加していくスタイルで多少ホッとした(テーブル設計や、論理削除が出てくる辺りにはツッコミどころを感じつつ...)。

ちなみに "2.3.2 外部キー" に書かれていた、

> 外部キーから参照される列には、一意性制約が必要である。

というのは、これまであまり意識してなかった。内部動作を想像すると、効率落ちるものの一意でなくても良さそうだなと...。
チャッピーによると「参照先の列には PRIMARY KEY または UNIQUE 制約が必要であるというルールは、SQL標準（ISO/IEC 9075）で明確に定められています。」とのことで SQL 標準で規定されているものだった。ただし MySQL については歴史的経緯で 8.4 より前は非ユニークが許容されていたとのこと。

参考: [MySQL 8.4で厳格化された外部キー制約仕様](https://gihyo.jp/article/2025/11/mysql-rcn0258)

また、"2.6 関数とトリガ" に載っていた関数とストアドプロシージャの違いについての本文中の NOTE と訳注での補足が以下のように書かれていて、

> NOTE 関数とストアドプロシージャという用語は、しばしば同じ意味で使われ、一般には同義語とみなされる。Postgres は例外である。Postgres のストアドプロシージャは関数に似たデータベースオブジェクトであり...ただし、CREATE PROCEDURE 文で作成し、値を返さない。関数は Postgres の初期から存在するのに対し、ストアドプロシージャは Postgres 11 で独立した API として導入された。

> [訳注] プロシージャは関数のような戻り値を持たないが、OUT や INOUT パラメータを用いて呼び出し元へ値を返すことはできる。

少し興味を持ったので調べてみたところ、NOTE における "一般には同義語とみなされる" という記述に反して SQL 標準や他の RDBMS においても割と違いがあるようだった(ここで言う "一般" は SQL 外の世界を指している可能性はある)。

ざっくり書くと、

- 関数は宣言的 SQL 寄りな存在で、クエリの評価順や読み取り一貫性・最適化を守るために副作用やトランザクション制御を許さない
- プロシージャは手続き的な処理に用いてトランザクション制御や副作用をサポートする

と言う感じで、値を返すかどうかよりも個人的にはしっくりきた。

関数・ストプロ周りの記述で他に気になったものとしては、EC サイトのショッピングカートへの商品追加やチェックアウトの処理を説明していた箇所で、

- 商品追加
  - pending 状態の注文データを取得
    - 存在しなかったら注文データを insert
  - 上記の注文データに紐づけて注文アイテムデータを merge で更新
- チェックアウト
  - pending 状態の注文データを取得
    - 存在しなかったら RAISE EXCEPTION
  - 合計金額を注文データに反映して、注文データのステータスを ordered へ更新

というような処理をロックを使わずに実装していた。

pending 状態の注文データ取得後にもう一方の処理が入り込むと問題となるはず(例: チェックアウト後の注文データに商品が追加される)。同じ注文データを操作するのは基本1アカウントという暗黙の仮定を置いているのかも知れないが...2章では MVCC や分離レベルについても解説がされているので、少しモヤっとした。

最後 "2.8 ロールとアクセス制御" の箇所では、テナントごとに PostgreSQL における database とロールを分けて制御する例を挙げている箇所で、

> ロールを 1 つ設定するだけでも、コマンドの多さに圧倒されるかもしれず...

とあり、全くもってその通りだなと思った...。

その後ろに、

> 心配はいらない。詳しく学べば、Postgres のロールと関連機能は理解しやすく、扱いやすいことがわかる。

ともある。

---

2章へのメモを丁寧めに整理しすぎて力尽きてきたので、以降はメモをほぼそのまま載せる。

## 3章 モダン SQL

### 3.1 モダン SQL とは何か

SQL-92 以降 SQL 標準の機能は5倍に拡大し、結果的に標準の中で基本的なリレーショナル SQL が占めるのは2割程度となっているとのことで、へーとなった。

### 3.3 共通テーブル式

本書ではさらっとした説明になっているが、他にも活用知りたい場合は [SQL緊急救命室](https://gihyo.jp/book/2024/978-4-297-14405-0) がオススメ。

#### 3.3.2 クエリで複数の CTE を使う

EXPLAIN を軽く導入しているのは良いと思ったが、複数の CTE に対する実行プランは初見の人は少し目が滑るかも？と思った。
また本文中の

> Subquery Scan on user_play_counts フェーズ
> Postgres は user_play_counts という CTE をマテリアライズし、

という記述に対し、訳注で "例に示された Subquery Scan は、CTE の結果が一時保存されたことを意味しない" と書かれていて分かりやすかった。

#### 3.3.3 CTE によるデータの変更

CTE 内の更新と主文における参照は read committedでどう動作するのか？と疑問を感じつつ読み進めていたが、

> 1 つのクエリには、データを変更または問い合わせる複数の CTE を含められる。ただしこの場合、すべての CTE は並行して実行され、データ変更 CTE による変更は、同じクエリ内の他の CTE からは見えない。

という説明や、その後1つのクエリ内は同一のスナップショットで動作するとあって、理解進んだ。

CTE 内の更新を参照するには以下のように明示的に RETURNING 句を使う必要がある。

```
WITH updated_play AS (  
    UPDATE streaming.plays
    SET play_duration = 200 
    WHERE id = 30
    RETURNING song_id, play_duration
)
SELECT s.title, s.duration,
       CASE 
           WHEN up.play_duration = s.duration THEN 'Moved Up the Rank'
           ELSE 'Rank Not Changed'
       END AS rank_change_status
FROM updated_play up
JOIN streaming.songs s ON s.id = up.song_id;
```

参考: https://www.postgresql.org/docs/current/queries-with.html#QUERIES-WITH-MODIFYING

### 3.5 ウィンドウ関数

こちらも活用方法を他にも知りたい場合は [SQL緊急救命室](https://gihyo.jp/book/2024/978-4-297-14405-0) がオススメ。

ただ、ウィンドウ関数の暗黙的挙動は難しすぎると思っていて、以前 [初見殺しな Window 関数を読み解く](https://hmarui66.github.io/posts/window-functions/) という記事を書いた(今回も読み直して、ORDER BY の指定による影響を理解し直した)。

## 4章 インデックス

PostgreSQL は B-link Tree だけど、さすがにそれは書かれていなかった(B-link Tree について以前書いた記事[入門 B-link tree](https://hmarui66.github.io/posts/b-link-tree/))。

また訳注に書かれていた、

- 実行計画の `read` の値が OS のページキャッシュからの読み込みも含むこと
- Index Only Scan において Heap アクセスを省略できるかどうかの補足
- 本文のインデックス作成後に ANALYZE しないとプランナーがすぐには利用しない場合があるという記述に対して、通常の列に対するインデックス作成時には既存の列統計情報を利用できる
- 本文のインデックスの対象には sum, lower のような関数を指定できるという記述に対して、集約関数はインデックス定義できない

などは助かった。
ちなみに3点目について軽く調べたところ、式インデックスの場合は ANALYZE 必要とのことらしい。

あと、Bitmap Index Scan と Bitmap Heap Scan についての説明も良いおさらいになった。
本書ではハッシュインデックスも紹介されていたが、そう言えばあまり使おうと思ったことないなと思った。レンジスキャンに対応できないのが大きい。

チャッピーと少しやり取りして知ったのだけど、ハッシュインデックスは初期からあったが PostgreSQL 10 より前は WAL に残らないこともあり非推奨だったとのこと。

## 5章 Postgres と JSON

リレーショナルのデータ型と、JSON の使い分けに言及している点、良かった。

jsonb についてのインデックスについては、以前 [PostgreSQL の jsonb におけるインデックス](https://hmarui66.github.io/posts/postgresql-jsonb-index/) という記事を書いたことを思い出した。

以下は自分用のメモ。

- json 型と jsonb 型の演算子・関数
  - 存在確認演算子 `?` は jsonb 型専用
  - json 型データを `jsonb_array_elements()` に渡せば使えるかと思ったが、関数の引数自体が jsonb 型を要求するためそのままでは使えない
    - `::jsonb` へのキャストが必要
  - `pizza->'toppings'->'meats' ? 'sausage'` が false になる理由
    - `?` 演算子は、対象が配列の場合は「トップレベルの文字列要素」の存在チェックとして動作
    - 中身がオブジェクトの配列(例：`[{"name": "sausage"}]`)になっている場合、直接 `?` ではヒットしないため、`jsonb_array_elements()` で各要素を展開して調べる必要がある
- Set-Returning Function(SRF)と LATERAL の違い
  - `jsonb_array_elements()` や `jsonb_object_keys()` のように複数行を返す関数を SRF と呼ぶ
  - SELECT 句の中に直接 SRF を書いた場合と、`FROM` 句で `LATERAL` を使った場合では行の生成ルールが異なる
    - SELECT 句内の複数 SRF: 結果が位置ごとに対応づけられ、要素数が少ない方は NULL で補完される(Zip的な動作)
    - FROM 句の `LATERAL`: 前の `FROM` 項目の結果を参照でき、複数組み合わせると直積になる
- JSONB に対するインデックス(B-tree と GIN)
- B-tree
  - JSON ドキュメント全体を単一の値として扱うため、JSON 内部の特定のキーや要素の検索には使えない
    - 上記の自分の記事で扱っている内容だけど、本書の記述を読んだだけだと意味は分からないだろうな...と思った
- GIN インデックス(デフォルトの `jsonb_ops`)
  - JSON 内のすべてのキーと値を分解し、1つの B-tree 的構造(posting list, treeなどの違いを抜きにすると)
  - スキャン時は各階層に含まれるものを拾いつつ、ネストしている場合は経路の要素の積集合をとる

## 6章 全文検索

- PostgreSQL 組み込みでトークン化、正規化の仕組みあるのか
  - →正規化処理が更新され、インデックスの再構築が必要になるケースもあるとのこと
- tsvectorのtsはtext search?
- そういえば GiST の i はどこから？
  - [Generalized Search Trees for Database Systems(VLDB)](https://www.vldb.org/conf/1995/P562.PDF) にも説明無さそう
- GiST についての参考資料
  - https://internals-for-interns.com/posts/postgres-indexes
  - https://int18.pgsql.cc/en/26-gist
  - https://habr.com/en/companies/postgrespro/articles/444742/
- GiSTを使った全文検索用インデックスの要素って、文章要約 Bag of Words 的だなーと思ってチャッピーとやりとりしていたら、ハッシュ取って OR を取るので bloom filter と同じ確率的データ構造になるよ、と言われてなるほどとなった
- GiST の Generalized な性質によって、拡張が処理を効率よく扱えるのだなと感じた

## 7章 Postgres の拡張機能

訳注が丁寧！

> 比較的保守的なコアエンジンと、Postgres を常に最先端に保つ拡張機能のエコシステムとが、絶妙なバランスを保っている。

これはそうだなーと。

## 8章 生成 AI のための Postgres

生成 AI、LLMという用語の使い方はやや怪しさを感じた...

> 再現率は取得された最近傍埋め込みのうち、実際に真の最近傍であるものがどれだけ含まれるかを測る指標

これについては、分母が逆なのでは？(適合率の説明になっている感)

> LLM と同様に、埋め込みモデルはハルシネーションを起こしやすい

埋め込みモデル自体がハルシネーションを起こすことはない認識。

## 9 時系列データのための Postgres

- テーブル定義にPKが無い
  - 以下の記事が参考になった
    - https://aws.amazon.com/jp/blogs/database/designing-high-performance-time-series-data-tables-on-amazon-rds-for-postgresql
- TimescaleDBのチャンクにチェック制約でデータのレンジがついている
  - 宣言的パーティションではチェック制約はいらないはず
    - TimescaleDB は宣言的パーティション導入前からあり歴史的な経緯とともに、プランナーによる制約の排除、チャンク管理メタデータとの整合性担保のためなどの理由があるとのこと by チャッピー
- time_bucket_gapfill の LOCF や、連続集約使うと、マテビューを自動更新できるのも便利
- 訳注で実行計画の読み方の補足あるのが良い
- TimescaleDB、列指向ストアも構成できるのか

## 10 地理空間データのための Postgres

流し気味に読んだ。
PostGIS使わなくても組み込みで幾何データ型と専用の演算があるのを初めて知った。

## 11 メッセージキューとしての Postgres

Postgres 上でメッセージキューを扱うかの指針が示されていて良かった。

また、CTE 内で locking read しつつ、主文でステータスをupdateする書き方も参考になった。

```
CREATE OR REPLACE FUNCTION mq.dequeue(messages_cnt INT)
RETURNS TABLE (msg_id BIGINT, message JSON, enqueued_at TIMESTAMPTZ) AS $$
BEGIN
  RETURN QUERY
  WITH new_messages AS (
    SELECT id FROM mq.queue
    WHERE status = 'new' ORDER BY created_at
    FOR UPDATE SKIP LOCKED
    LIMIT messages_cnt
  )
  UPDATE mq.queue q
  SET status = 'processing'
  FROM new_messages WHERE q.id = new_messages.id
  RETURNING q.id, q.message,
    date_trunc('seconds',q.created_at) AS created_at;
END;
$$ LANGUAGE plpgsql;
```

LISTEN/NOTIFYは同じ接続じゃないとリアルタイムで通知されないというようなことが書かれていて、本当?となったが、あくまで本書で使っている psql の接続だとそうなるという話だった(書籍内でちゃんと説明されている)。

後半は [pgmq](https://github.com/pgmq/pgmq) という PostgreSQL 上で動作する軽量なメッセージキューの拡張の説明がされていて、便利そうだと感じた。

Aurora PostgreSQL ではサポートされていない拡張だが、制限はあるものの[SQL Only の導入](https://github.com/pgmq/pgmq/blob/main/INSTALLATION.md#sql-only-installation)もできるとのことで、少し試してみたくなった。

## 付録 A

count(*)の最適化を実行プランから見ててよい。

## 付録 B

Postgresを利用すべきではないケースが書かれていて良い。ただ、かなり簡素な内容ではある。

---

3段階くらいで息切れした記事となったが、本書自体はとても楽しめ、色々深堀りしたいネタもストックできた。
