# 素屿·暖焙 · 运营后台

面向店主与店员的日常运营后台：查看并处理顾客订单、管理商品分类、新建/编辑商品与 SKU、完整编辑 SKU 定制项、上传与管理真实商品图片、调整履约时段容量 / SKU 日产能 / 可售库存。所有数据均来自运行中的 FastAPI 后端，**没有任何本地 mock 数据回退**（旧四款商品的本地 SVG 演示插画仅作为历史 `imageKey` 的回退展示）。

- 技术栈：Vue 3（`<script setup lang="ts">`）、Vite、TypeScript、Vue Router、Pinia、Element Plus（中文 locale）、`@element-plus/icons-vue`
- 开发地址：<http://127.0.0.1:5174>
- 后端地址：<http://127.0.0.1:8000>（API 前缀 `/api/v1`，图片访问路径 `/media/products/<文件>`）
- 生产预览地址：<http://127.0.0.1:4174>（`npm run preview`）

---

## 一、启动方式

环境要求：Node.js 20.19+ / 22.12+（开发时使用 Node 26.13.1、npm 11.20.0）；后端需已按 `vegan-bakery-api/README.md` 启动在 `http://127.0.0.1:8000`。

```bash
cd "C:\Users\Ethan\Desktop\xian_baking _project\vegan-bakery-admin"
npm install
npm run dev          # http://127.0.0.1:5174
```

其他脚本：

```bash
npm run typecheck    # vue-tsc --noEmit
npm run build        # 类型检查 + 生产构建到 dist/
npm run preview      # 生产构建预览 http://127.0.0.1:4174
```

### Vite 代理（开发与预览）

`vite.config.ts` 同时为 **server** 与 **preview** 配置了代理，目标均为 `http://127.0.0.1:8000`：

- `/api` → 后端 API（`/api/v1/...`）
- `/media` → 后端媒体只读路径（`/media/products/<文件>`，不经过 `/api`）

因此前端 `<img src="/media/products/...">` 在开发（5174）与预览（4174）下都直接请求同源路径即可显示真实上传结果；后端返回的相对 URL **不在前端硬编码主机名或拼接磁盘路径**。开发端口固定 `127.0.0.1:5174`、预览端口固定 `127.0.0.1:4174`，均启用 `strictPort`，不覆盖顾客端 5173。

### 环境变量（`.env` / `.env.example`）

只包含公开配置：

```dotenv
VITE_API_BASE_URL=/api/v1
```

前端源码、`.env`、README 均**不包含**管理员账号、密码、签名密钥或支付密钥。

### 管理员凭据从哪里获得

- 管理员账号由后端种子脚本（`scripts.seed_dev`）按后端本地 `.env` 中的 `ADMIN_BOOTSTRAP_USERNAME` / `ADMIN_BOOTSTRAP_PASSWORD` 初始化；登录页不提供演示账号提示。
- 需要真实凭据时，请向项目管理员获取，或由后端负责人在本地查看后端的 `.env`（权限 600，禁止提交或分享）。本仓库不记录具体值。
- 管理员认证与顾客访客令牌完全独立：登录请求 `POST /api/v1/admin/auth/login`，业务请求携带 `Authorization: Bearer <管理员 token>`。

---

## 二、已实现页面

| 路径 | 页面 | 说明 |
| --- | --- | --- |
| `/login` | 管理员登录 | 用户名、密码、显示/隐藏密码、回车提交、加载与禁用状态；错误展示后端 `message`；已登录访问 `/login` 自动回到 `/orders` |
| `/` | 重定向 | 重定向到 `/orders` |
| `/orders` | 订单工作台 | 快捷视图 + 高级筛选 + 路由 query 同步 + 分页 + 手动/自动刷新 + 空/错/骨架状态 |
| `/orders/:orderNo` | 订单详情与处理 | 履约安排、联系人、商品行快照（图片优先 `imageUrl` 快照，旧订单回退 `imageKey`）、金额、事件时间线、合法下一步处理面板、确认弹窗、409 冲突重取、移动端底部主操作条 |
| `/categories` | 商品分类管理 | 展示全部分类（含停用与商品数）、新建/编辑分类、启停确认、409 在弹窗内显示；无物理删除 |
| `/products` | 商品与 SKU 管理 | 新建草稿商品、编辑商品、新增/编辑 SKU、SKU 定制项完整编辑器、商品图片上传/预览/排序/主图/说明/移除、上下架准备检查 |
| `/capacity` | 产能与库存 | 三个页签：履约时段容量、SKU 每日制作能力、可售库存；库存页签结合后端 `trackInventory` 更准确区分库存型与产能型 SKU |
| 未知路径 | 404 | 在后台布局内显示 404，可返回订单工作台 |

整体布局（`layouts/AdminLayout.vue`）：桌面固定侧栏可折叠为图标栏；≤960px 改为抽屉导航。顶栏包含面包屑/当前页标题、刷新当前页按钮、管理员名称与角色、退出按钮。侧栏列出订单工作台、商品与 SKU、商品分类、产能与库存四个真实功能，不放“数据大屏 / 营销 / 财务”等无功能入口。

### 页面细节

**订单工作台 `/orders`**

- 快捷视图是真实查询参数组合：
  - 全部：无筛选
  - 待制作：`paymentStatus=paid&productionStatus=pending&fulfillmentStatus=unfulfilled`
  - 制作中：`paymentStatus=paid&productionStatus=in_progress`
  - 待履约：`paymentStatus=paid&productionStatus=ready&fulfillmentStatus=unfulfilled`
  - 待退款：`paymentStatus=refunding`
- 高级筛选仅提供后端支持的 `channel`、`fulfillment`、`paymentStatus`、`productionStatus`、`fulfillmentStatus`；不传无效参数。
- 分页使用 `limit` / `offset`，显示总数与当前范围；筛选、分页、每页条数都写入路由 query（camelCase），刷新与分享 URL 可恢复；筛选条件变化时 `offset` 归零。
- 支付、制作、履约三个状态始终独立显示文字标签，不合并成单字段。
- 手动刷新按钮 + 顶栏刷新；当前标签页可见且没有进行中的请求时，每 30 秒静默刷新一次，离开页面清理计时器。
- 每次请求通过 `AbortController` + 序号闸门（`utils/abort.ts`）取消旧请求，晚回来的旧响应不会覆盖新筛选结果。
- 初次加载失败显示完整错误状态（不显示任何本地数据）；已有数据时刷新失败保留上次结果并明确提示。

**订单详情与流转 `/orders/:orderNo`**

- 展示订单号、创建/支付时间、预约或预计发货日期（`YYYY-MM-DD 周X`）、时段、三个状态、联系人/手机号/顾客编号、门店或片区与完整履约地址、物流信息、预占到期、取消原因与 `cancelPolicy`。
- 商品行展示商品名、SKU 规格/ID、数量、单价、定制项与价差、行小计，并标明是下单时快照；商品行缩略图优先使用后端返回的 `imageUrl` 快照，旧订单没有 `imageUrl` 时回退 `productImageUrl(imageKey)` 本地演示插画（未改动订单业务逻辑）。
- 金额直接使用后端字段：商品小计（含定制价差）、其中定制价差、运费、优惠、实付/应付合计；全部按整数分经 `formatMoney` 显示为 `¥238.00`。
- 事件时间线映射 `order_created`、`payment_succeeded`、`production_status_changed`、`fulfillment_status_changed` 等事件为可读标签、操作者、从/到状态、物流与备注；时间戳按浏览器本地时区展示。
- 处理面板只显示合法下一步（无任意状态下拉）：

| 条件（均需 `paymentStatus === "paid"`、未取消、履约未完成） | 按钮 | 请求 |
| --- | --- | --- |
| 非寄送订单，制作 `pending` | 开始制作（主） | `productionStatus → in_progress` |
| 非寄送订单，制作 `pending` | 直接标记制作完成（次） | `productionStatus → ready` |
| 全国寄送订单，制作 `pending` | 备货完成（不显示“开始制作”） | `productionStatus → ready` |
| 制作 `in_progress` | 制作完成 | `productionStatus → ready` |
| 自取 + 制作就绪 + 履约 `unfulfilled` | 已备好，开放取货 | `fulfillmentStatus → ready_for_pickup` |
| 自取 + 履约 `ready_for_pickup` | 确认顾客已取货 | `fulfillmentStatus → completed` |
| 同城配送 + 制作就绪 + `unfulfilled` | 开始配送 | `fulfillmentStatus → out_for_delivery` |
| 同城配送 + `out_for_delivery` | 确认已送达 | `fulfillmentStatus → completed` |
| 全国快递 + 制作就绪（`ready`，或后端已返回 `not_applicable`）+ `unfulfilled` | 填写快递并发货 | 弹窗必填快递公司/快递单号，`fulfillmentStatus → shipped` |
| 全国快递 + 履约 `shipped` | 确认已签收 | `fulfillmentStatus → completed` |

- 自取与同城配送严格要求制作状态达到 `ready` 才显示履约动作；全国快递在 `pending` / `in_progress` 时同样不显示发货，仅 `ready` 或后端已有的 `not_applicable` 才解锁。
- 制作 `ready` / `cancelled` / `not_applicable` 不显示制作按钮；`completed` / `cancelled` 不显示推进按钮。
- 未支付订单解释“等待顾客支付，不能进入制作或履约”，不提供手动标记已支付或调用顾客 `demo-pay`；已取消订单解释取消原因。
- 每次操作都有确认弹窗，明确显示操作内容与状态变化（例如 制作状态：待制作 → 制作中）；可选备注最多 255 字；发货弹窗校验快递公司/快递单号（去空白后必填，各最多 64 字）。
- 提交期间禁用重复点击并显示 loading；成功后直接用后端返回的 `AdminOrder` 更新页面与事件，不做乐观更新。
- 返回 409（`INVALID_TRANSITION` / `ORDER_CANCELLED` 等）时：展示后端原因、关闭弹窗、重新获取订单，并提示“可能已被其他店员更新”。
- 其他错误（如 422）在弹窗内展示后端 `message`，保留用户输入，不改界面状态。
- 移动端/窄屏（≤1024px）处理面板位于内容下方，并在底部固定显示“下一步”主操作条（与处理面板同一套规则）；发货弹窗等所有弹窗均适配 390px。

**商品分类 `/categories`**

- 读取 `GET /admin/categories`（含停用分类与每个分类的后台商品数 `productCount`），按「排序值, id」展示名称、id、描述、排序、商品数与启停状态；停用分类额外提示其下商品不会出现在顾客端。
- **新建分类弹窗**：可选 `id`（留空由后端生成 `cat-xxxxxxxx`；填写时校验 `^[a-z0-9][a-z0-9_-]{0,31}$` 并提示只能使用小写字母、数字、下划线、连字符，创建后不可修改）、必填名称（≤64）、描述（≤255）、排序（整数）、是否启用。请求 `POST /admin/categories`，重复 id 的 409（如「分类标识已存在」）在弹窗内展示并保留输入。
- **编辑分类弹窗**：id 只读，只提交发生变化的 `name` / `description` / `sortOrder` / `isActive`（PATCH 语义）。
- **停用前确认**：列表“停用分类”按钮与编辑弹窗中关闭启用开关都会二次确认，说明公共导航不再展示该分类、其下商品不会向顾客销售，但分类/商品记录与历史订单数据保留，可随时重新启用。
- 不提供物理删除按钮（后端不支持删除分类）。
- 所有新建/修改/启停以后端返回的分类对象为准更新列表并提示成功；手动刷新与顶栏刷新同步。

**商品与 SKU `/products`**

- 页面顶部简要说明：新商品默认下架草稿；至少有一个启用的匹配 SKU 且所属分类启用才能上架；图片通过真实后端上传，未上传时使用品牌占位图。删除了旧版“当前不能新增商品 / 图片 / 定制项”等过时提示。
- 商品状态：
  - `已上架`（`isActive=true`）
  - `草稿 · 待完善`（未上架且缺少硬性准备条件，或新商品尚无真实图片也尚无旧款演示插画）
  - `已下架`（未上架但准备检查全部通过）
- 未上架商品卡展示「上架准备」检查项：分类是否启用、启用 SKU 数、销售通道与启用 SKU 履约方式是否匹配、展示图片数量（图片缺失仅作为建议项，不阻止上架）。同时展示具体阻塞说明与下一步按钮。
- **新建商品弹窗**（`ProductCreateDialog.vue`，`POST /admin/products`，201）：
  - 必填：`name`、`categoryId`（来自后台分类接口，含停用标记）、`description`、`channels`（至少一个 `local` / `express`）。
  - 可选：`slug`（留空自动生成；填写校验 `^[a-z0-9]+(?:-[a-z0-9]+)*$`，创建后不可修改）、`tagline`、`story`、`storage`、`shelfLife`、`leadTimeDays`（0–30 整数）、`badge`、`sortOrder`（-100000–100000）、`demoNote`。
  - `ingredients`、`allergens`、`highlights` 使用可增删的标签列表编辑器（`StringListEditor.vue`）：逐项添加/移除、自动去空白、空内容不添加、不按英文逗号拆分、单项 ≤200 字、最多 50 项。
  - 可选首个初始 SKU（开关默认关闭）；关闭时保存为**无 SKU 草稿**（后端支持的合法状态），之后可在同一商品卡继续新增多个 SKU。初始 SKU 字段与新增 SKU 一致（规格、编码、元→整数分、限购、合法履约方式、isActive、trackInventory、开启时的 initialStock、可选 sortOrder）。
  - 请求只提交 `ProductCreateIn` 字段，不提交 `isActive`（由后端强制 `isActive:false`）、图片、元数据或 `productCount`；创建成功后用返回的完整后台商品加入/排序列表，并显示“下一步”提示。
  - 若未来扩展为创建后追加图片/定制项步骤，也遵循“商品草稿已保存，但后续步骤失败”时保留草稿入口重试的原则；当前创建为单次原子 POST（选择初始 SKU 时由后端事务处理），失败时弹窗内展示后端原因并保留输入。
- **编辑商品弹窗**（`ProductEditDialog.vue`，`PATCH /admin/products/{productId}`）：
  - 新增/补齐可编辑字段：`categoryId`（分类下拉来自后台分类接口，含停用分类；选择停用分类时警告保存后不能上架，由后端最终校验）、`ingredients`、`allergens`、`highlights`、`sortOrder`、`demoNote`，并保留 `name`、`tagline`、`description`、`story`、`storage`、`shelfLife`、`leadTimeDays`、`badge`、`channels`。
  - `slug` 只读展示、不提交到 PATCH；图片、SKU、定制项、`isActive` 不通过此表单提交。
  - 只提交真正发生变化的字段；`badge` / `demoNote` 清空传 `null`；`ingredients` 等数组清空传 `[]`（不用空字符串冒充数组）；`description` 保持后端必填约束。
  - 销售通道与启用 SKU 的履约方式不匹配时阻止保存并说明调整方式；无修改时不发送请求并提示。
  - 弹窗内展示商品主图预览（真实 `imageUrl` 优先，旧款回退本地演示插画，新商品无图显示品牌占位）与「管理图片」入口。
- **上架/下架**：沿用卡片开关 + 二次确认，不做乐观更新（开关值始终来自后端返回）。上架确认框展示「上架准备检查」结果与阻塞项说明；即使前端发现阻塞项仍允许提交，由后端做最终校验（例如分类停用返回 422「商品所属分类已停用，不能上架该商品」），后端拒绝时用可关闭错误提示展示真实原因，开关保持未改变。下架确认说明顾客端不可见、记录不删除、历史订单快照不变。
- **新增 SKU**（`SkuCreateDialog.vue`，`POST /admin/products/{productId}/skus`，201，返回完整后台商品并替换卡片）：
  - 字段：`specLabel` 必填；`code` 必填且全局唯一（`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`，冲突 409 在弹窗内显示「SKU 编码已存在」）；售价按「元」输入，经 `utils/money.ts` 的字符串整数运算精确转换为整数 `priceCents`（`0` 元原样提交、不浮点乘法）；`maxPerOrder` 1–99；`fulfillments` 至少一个；`isActive` 默认启用；`trackInventory` 默认关闭，开启时可填非负整数 `initialStock`（关闭时不提交 >0 库存）；`sortOrder` 可选。
  - 履约方式按商品 `channels` 给出合法选项：`local` 可选 `pickup` / `local_delivery`，`express` 只能 `express`；同一 SKU 不能混选鲜作与寄送两类（与后端兼容规则一致）。商品通道无可用组合时给出明确说明。
  - 新增成功后卡片“下一步”提示：鲜作 SKU 到产能页配置每日制作能力/时段，快递库存 SKU 检查可售库存；不自动修改产能或库存。
- **编辑 SKU**（`SkuEditDialog.vue`，`PATCH /admin/skus/{skuId}`）：
  - 支持 `specLabel`、`code`、`priceCents`、`maxPerOrder`、`fulfillments`、`isActive`、`sortOrder`、`trackInventory`（只提交变化字段，不提交 `stockQuantity`）。
  - 修改 `trackInventory` 时显示明确提示并在保存前二次确认：说明是否启用库存管理会影响库存页展示与下单预占/扣减，库存具体数量需到产能库存页调整，不在此弹窗覆盖。
  - 履约方式按商品通道给出合法选项，不匹配时警告；后端拒绝时在弹窗内展示真实 message 并保留用户输入（例如停用分类/通道变化后后端返回的履约兼容 422）。
  - 旧 SKU 的定制项在编辑弹窗内展示摘要，并提供「编辑定制项」按钮跳转到完整编辑器。
- **定制项编辑器**（`CustomizationEditorDialog.vue`）：
  - 从 SKU 行「定制项」按钮打开，打开时调用 `GET /admin/skus/{skuId}/customizations`，将返回数据深拷贝为表单，未保存改动不会污染列表。
  - 支持文本项 `text` 与选项项 `choice`，最多 20 项；可添加文本项/选项项、删除项、上移/下移（顺序即最终数组顺序，无需拖拽库）。
  - 每项字段：`id`（新项校验 `^[a-z][a-z0-9_-]{0,63}$` 且同 SKU 唯一；已有项只读）、`label`（1–128）、`group`（cake/gift/service/note）、`helpText`（≤255）、`required`。
  - 文本项：`maxLength`（1–255，可留空）、`placeholder`（≤255）、`defaultValue`（≤255 且不得超过最大字数）；不发送 `choices`。
  - 选项项：至少 1 个、最多 50 个 choice；每个 choice 有 `value`（`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`，同一选项内唯一；已有 value 只读）、`label`（≤128）、价差按「元」输入并精确转为非负整数 `priceDeltaCents`（≤1,000,000 分）、可选 `hint`（≤128）；`defaultValue` 必须为某个合法 value，删除默认选项时自动改选第一个合法选项；不发送 `maxLength` / `placeholder`。
  - 字段长度、ID/value 格式、重复、默认值合法性均在前端即时提示；保存时整组提交 `PUT /admin/skus/{skuId}/customizations` 完整有序数组，后端返回最新定义并更新对应 SKU。
  - 移除已有模板项或整体保存空数组前有确认说明：只停用模板，不影响历史订单快照；顾客端之后的新报价不再提供它，已存在的未完成购物袋再次试算时会按新规则校验。
  - 保存失败（后端拒绝）时保留全部表单输入与滚动位置，错误显示在固定 footer 与浮层提示中（含后端 message 与字段路径）。
- **商品图片管理**（`ProductImagesDialog.vue`）：
  - 从商品卡「管理图片」或编辑商品弹窗进入；打开调用 `GET /admin/products/{productId}/images`，展示主图标识、真实缩略图预览（`el-image` 可点击放大）、`altText`、排序、尺寸、文件大小、`contentType`、图片 ID 与后端返回的相对 URL。
  - 上传支持 JPEG / PNG / WebP（`accept` 排除 SVG）；可多选文件，逐个顺序调用 `POST /admin/products/{productId}/images`（`FormData` 每次只含一个 `file`，不伪造 multipart 数组），逐项显示等待/上传中/成功/失败结果；`altText` 与“设为主图”应用于本次上传（多选时仅第一张按主图上传）。前端对类型/大小仅作提示，最终以后端校验为准；`FILE_TOO_LARGE`（413，默认 5MB）与格式不支持（422）等真实错误显示在对应文件结果中，不影响已成功上传的文件与已保存图片。
  - 上传成功后重新读取图片列表确保主图标记只有一个；支持设置主图、取消主图（二次确认并说明后端会自动提升下一张；仅剩一张时按钮禁用，不发送会触发 422 的取消主图请求）、上移/下移（立即调用 `PUT /admin/products/{productId}/images/order`，提交当前全部 imageIds 且不重复，以后端返回顺序为准）、编辑 `altText`（`PATCH` 仅提交 `altText`）、移除展示（二次确认说明只从商品展示撤下、文件和历史订单图片保留；`DELETE` 返回更新后的完整商品并替换卡片数据）。
  - 所有修改类操作期间全局禁用按钮并显示进行中提示，防止并发提交产生乱序；未保存的 altText 草稿在其他操作刷新列表时不会被覆盖。
  - 商品卡、编辑弹窗与图片管理统一使用后端返回的真实 URL；旧四款没有 `imageUrl` 时回退 `productImageUrl(imageKey)`；新商品无图时显示简洁的品牌占位（不把未知键显示成莓果蛋糕）。
- 商品卡同时展示真实主图、图片数量、分类名（含分类停用标记）、排序、SKU 库存方式（库存管理 / 制作产能）与定制项数量。

**产能与库存 `/capacity`**

- 业务日期一律按 `Asia/Shanghai` 取“今天”（`Intl.DateTimeFormat` + 日历键计算），绝不用 `toISOString().slice(0, 10)`；默认日期范围为今天起未来 7 天（含首尾）。日期选择器统一 `value-format="YYYY-MM-DD"`。
- **履约时段容量**：`GET/PUT /admin/capacities/slots`。按日期范围与履约方式查询；展示容量、已预占、已确认、可售余量（关闭时为 0）、关闭原因。批量调整弹窗字段：日期范围、履约方式、已有规则时段（从后端容量记录归纳，不能输入任意新时段）、新容量、是否关闭、原因。点击“查看影响并确认”时会重新读取所选范围真实数据，进入第二步显示影响日期范围、已有记录条数、已预占/已确认合计、单日最高占用与警告（关闭、调低、低于占用），确认按钮文案具体（“确认调整容量” / “确认关闭时段”）。
- **SKU 每日制作能力**：`GET/PUT /admin/capacities/sku-daily`。按日期范围与 SKU 查询；表单从后台商品选择 SKU（自动包含新建商品与新 SKU），只列出该 SKU 支持的履约方式；SKU 下拉对 `trackInventory=true` 的 SKU 标注「［库存管理］」；同样两步确认影响范围与当前占用。
- **可售库存**：`GET/PUT /admin/inventory/{skuId}`。后台商品接口已返回 `trackInventory`：仅对 `trackInventory !== false` 的 SKU 请求库存接口，`trackInventory=false` 的 SKU 直接归入“使用制作产能而非库存”，不再逐个探测产生 404；旧接口未返回 `trackInventory` 时仍按原方式逐个 `GET /admin/inventory/{skuId}` 并以业务 404 兜底归类。有库存记录的 SKU 显示库存卡片与“调整库存”；调整弹窗展示库存总量、已预占、已售出、调整后剩余预览，二次确认后 `PUT /admin/inventory/{skuId}`；后端因低于占用拒绝时显示原因并重新读取库存。新建的库存型 SKU 会自动出现在库存页签。
- 预占与确认数量只读，不能直接编辑。

---

## 三、使用的真实后端接口

所有请求基址由 `VITE_API_BASE_URL`（默认 `/api/v1`）决定；仅调用后端现有接口：

| 方法 | 路径 | 前端用途 |
| --- | --- | --- |
| POST | `/admin/auth/login` | 管理员登录（不携带旧令牌） |
| GET | `/admin/me` | 启动/会话校验管理员身份 |
| GET | `/admin/categories` | 后台分类列表（含停用分类与商品数） |
| POST | `/admin/categories` | 新建分类（201；`id?`、`name`、`description?`、`sortOrder?`、`isActive?`） |
| PATCH | `/admin/categories/{categoryId}` | 修改分类（只提交变更字段） |
| GET | `/admin/products` | 后台商品与 SKU 列表（含下架、图片元数据、`trackInventory`、完整定制项） |
| POST | `/admin/products` | 新建商品（201，默认下架草稿，可带初始 SKU） |
| PATCH | `/admin/products/{productId}` | 修改商品字段（只提交变更字段，含分类/数组/排序/上下架） |
| POST | `/admin/products/{productId}/skus` | 新增 SKU（201，返回完整后台商品） |
| PATCH | `/admin/skus/{skuId}` | 修改 SKU 字段（只提交变更字段，返回完整后台商品） |
| GET | `/admin/skus/{skuId}/customizations` | 读取 SKU 当前启用的有序定制项 |
| PUT | `/admin/skus/{skuId}/customizations` | 整组保存完整有序定制项数组 |
| GET | `/admin/products/{productId}/images` | 当前展示图片列表（含元数据） |
| POST | `/admin/products/{productId}/images` | multipart 上传单张图片（201，字段 `file`、可选 `altText` / `isPrimary`） |
| PUT | `/admin/products/{productId}/images/order` | 整组重排（`{ imageIds: [...] }` 必须包含当前全部展示图片且不重复） |
| PATCH | `/admin/products/{productId}/images/{imageId}` | 修改图片 `altText` / `sortOrder` / `isPrimary`（仅提交变更字段） |
| DELETE | `/admin/products/{productId}/images/{imageId}` | 从商品展示移除图片（返回更新后的完整后台商品；文件保留） |
| GET | `/admin/orders` | 订单列表（仅后端支持的筛选与分页参数） |
| GET | `/admin/orders/{orderNo}` | 订单详情与事件 |
| POST | `/admin/orders/{orderNo}/transition` | 推进制作 / 履约状态 |
| POST | `/admin/orders/{orderNo}/refund` | 仅开发环境 `refunding` 订单的模拟退款（见下方限制） |
| GET | `/admin/capacities/slots` | 查询时段容量 |
| PUT | `/admin/capacities/slots` | 批量设置时段容量 |
| GET | `/admin/capacities/sku-daily` | 查询 SKU 日产能 |
| PUT | `/admin/capacities/sku-daily` | 批量设置 SKU 日产能 |
| GET | `/admin/inventory/{skuId}` | 查询可售库存 |
| PUT | `/admin/inventory/{skuId}` | 设置可售库存（`stockQuantity`） |

写请求均自动携带管理员 Bearer 令牌，不调用顾客端 `demo-pay`、访客认证或其他无关接口。未实现任何真实微信支付、真实退款、骑手、地图、发票、会员、优惠券或统计大屏。

---

## 四、会话、HTTP 层与安全

- 管理员会话保存在 **当前标签页 `sessionStorage`**（键 `suyu-admin.session.v1`：`token`、`tokenType`、`expiresAt`、`admin`）。刷新当前标签页保持登录，关闭标签页自动清除；不写入 `localStorage`、URL 或日志。
- 路由守卫保护全部业务页面（含 `/categories`、`/products`、`/capacity`）与 404 页；应用启动或存在会话时调用 `GET /admin/me` 校验。以下情况清除会话并回登录页：本地 `expiresAt` 已过期、接口返回 401、令牌身份（`id`/`username`）与本地保存的管理员不一致。
- 网络/服务暂时不可用时不清除会话，允许进入后台外壳并展示错误状态与顶部校验警告。
- 统一 HTTP 层（`src/services/http.ts`）：
  - 拼接 API 基址、自动附带 `Authorization: Bearer <token>`、15 秒普通请求超时、60 秒上传超时、外部取消信号；接受所有 2xx 响应（200/201/204 等）。
  - JSON 请求设置 `Content-Type: application/json` 并序列化；`body` 是 `FormData` 时**不设置** `Content-Type`、不 `JSON.stringify`，交由浏览器自动生成 `multipart/form-data; boundary=...`。
  - 解析后端统一错误 `{ code, message, field, details }`，转换为 `AdminApiError`；兜底解析 FastAPI `detail`；413 兜底映射为 `FILE_TOO_LARGE`（默认 5MB 提示）；409 `CONFLICT`、422、404、401、超时、网络错误均有可读中文提示，不透出堆栈、请求头、HTTP 细节或令牌。
  - 所有管理请求 401 时统一结束会话并跳登录页；登录接口不触发全局 401 处理。只有“当前存储的会话正是发起该请求的令牌”时才清理，避免旧令牌的迟到 401 清掉新会话。
  - 403 / 409 / 422 / 413 / 500 / 超时 / 网络错误均可读展示；操作类错误不自动瞬间消失（`ErrorState` 或可关闭的 8 秒错误轻提示 / 弹窗内错误提示）。图片上传的单文件错误同时保留在上传结果列表中。
- 退出登录只清除本地会话并 `router.replace('/login')`；确认框明确说明“不会调用服务端注销接口（后端令牌在有效期内仍然有效）”，不假装服务端注销。退出后浏览器后退或直接访问受保护页面都会被守卫拦回登录页。

---

## 五、开发环境模拟退款（限制说明）

- 仅当 `import.meta.env.DEV === true`（Vite 开发服务器）且订单 `paymentStatus === "refunding"` 时，订单处理面板才显示虚线框“仅开发环境 · 非正式微信退款”和按钮 **开发环境模拟退款**。
- 点击后弹出二次确认（“确认执行开发环境模拟退款？”/“确认模拟退款”），确认后调用 `POST /api/v1/admin/orders/{orderNo}/refund`，再重新获取订单。
- **这不是正式微信退款**，仅用于联调后端“关单后到账”异常路径；不会对已支付订单伪造通用“退款成功”按钮；`npm run build` 的生产构建中该入口始终隐藏（已用生产预览 4174 验证）。
- 后端目前没有通过公开顾客/管理接口产生 `refunding` 订单的路径，本轮未对真实 `refunding` 订单实际执行模拟退款（未直接改库造单）；沿用既有验证结论。

---

## 六、后端尚不支持 / 本轮未做

- 物理删除商品、分类、SKU 或图片记录：后端只支持下架/停用/从展示移除，后台不提供假删除按钮；图片移除不删除磁盘文件（历史订单图片 URL 仍可访问），物理清理任务尚未实现。
- 第二轮“经营设置”页面：门店设置、配送片区、全国快递、满减规则、取消说明设置页未在本轮实现（后端接口存在，本轮按要求不接）。
- 真实微信支付、真实微信退款、正式支付回调管理；`refund` 仅为开发/测试环境模拟。
- 服务端注销 / 令牌吊销 / 刷新令牌 / 角色细分权限（当前所有管理员登录后权限一致）。
- 订单日期筛选、消息通知、打印小票/面单。
- `booking`（预约窗口 7 天、预占时长、时区）仍由后端配置决定，无后台修改入口；新建时段规则 / 日历 / 节假日设置仍未提供，页面中的时段只能从后端已有容量记录归纳。
- 骑手、地图、物流轨迹、发票、会员、优惠券、统计大屏。
- 生产环境模拟支付/模拟退款入口。

---

## 七、工程结构

```text
src/
  main.ts                    应用入口：Pinia、Router、Element Plus 中文 locale、全局 401 处理
  App.vue                    仅承载 <router-view />
  layouts/
    AdminLayout.vue          侧栏（可折叠 / 移动端抽屉）、顶栏、面包屑、刷新、退出
  pages/
    LoginPage.vue            管理员登录
    OrdersPage.vue           订单工作台
    OrderDetailPage.vue      订单详情与流转（图片快照优先 imageUrl，回退 imageKey）
    CategoriesPage.vue       商品分类管理
    ProductsPage.vue         商品与 SKU 管理（编排所有商品弹窗）
    CapacityPage.vue         产能与库存（三个页签）
    NotFoundPage.vue         404
  components/
    common/                  StatusTag、CopyButton、ErrorState、PageHeader、StringListEditor（标签数组编辑）
    layout/                  SidebarNav
    orders/                  OrderCard、OrderStatusGroup、OrderActionPanel、OrderActionDialog、OrderEventsTimeline
    products/                ProductCard、ProductCreateDialog、ProductEditDialog、SkuCreateDialog、SkuEditDialog、
                             CustomizationEditorDialog、ProductImagesDialog、CategoryFormDialog
    capacity/                SlotCapacityTab/Dialog、SkuDailyCapacityTab/Dialog、InventoryTab/Dialog
  composables/
    usePageRefresh.ts        向顶栏注册当前页面刷新处理器
  stores/
    auth.ts                  会话、ensureValidated()（/admin/me）
    ui.ts                    侧栏折叠、顶栏刷新事件
  services/
    http.ts                  统一请求、AdminApiError、FormData 上传、超时/取消、401/413 处理
    session.ts               sessionStorage 会话读写与校验
    authService.ts / orderService.ts / catalogService.ts（分类/商品/SKU/定制项/图片） / capacityService.ts
  router/
    index.ts                 路由与守卫；meta.d.ts 扩展 RouteMeta（navKey 含 categories）
  types/                     api / auth / catalog / order / capacity
  utils/
    money.ts                 formatMoney、字符串精确元→分转换
    catalog.ts               上架准备检查、通道履约兼容、SKU 下一步提示、分类展示名
    assets.ts                商品真实图优先、旧 imageKey 插画映射、文件大小格式化
    labels.ts                状态/通道/履约/定制分组标签与色调节点
    date.ts                  Asia/Shanghai 业务日期、日历键、本地时间格式化
    orderWorkflow.ts         合法下一步按钮的唯一计算入口与面板说明
    orderEvents.ts           事件时间线可读化
    orderQuery.ts            订单筛选/快捷视图/路由 query 解析与生成
    capacity.ts              日期范围、规则归纳、日分组、占用与影响计算
    abort.ts                 只接受最新响应的请求闸门
    validators.ts            整数解析、正则（slug/分类 id/SKU code/选项 id/value）、数组比较
    feedback.ts              可关闭的错误/警告轻提示
  styles/                    tokens.css（品牌变量）、element.css（Element Plus 品牌覆盖与弹窗窄屏适配）、base.css
  assets/                    本地品牌图与 4 个旧款商品 SVG
```

所有 SFC 均使用 `<script setup lang="ts">`；无 Tailwind、无图表库、无拖拽库、无未使用的 UI 依赖。

---

## 八、验证记录（本轮实际执行）

- `npm run typecheck`、`npm run build` 成功（仅有 Element Plus 全量引入导致的 chunk > 500 kB 提示，不影响功能）。
- 开发服务 `http://127.0.0.1:5174` 运行：`/api/v1/health` 200、`/media/products/<文件>` 200 `image/png`。
- 生产预览 `http://127.0.0.1:4174` 临时启动验证：`/`、`/api/v1/health`、`/media/products/<文件>` 均 200，验证后已停止预览进程。
- 使用系统 Chrome + Playwright Core（验证期间临时安装在忽略目录 `.tools/`，验证结束后清理，不属于应用依赖）完成真实后端联调；全部通过正常登录页使用本地管理员凭据（未在源码、README、截图或日志中记录密码/令牌）：
  - **主流程 20 步（桌面 1440×960）**：登录守卫；分类 409 重复 id 弹窗提示 → 创建 `admin-accept-20261227114207` → 编辑分类只提交变更字段；新建商品校验（空表单、slug 正则、亮点空行/含英文逗号不拆分）→ 无 SKU 草稿 `p-f5de038e6b4e`；编辑商品（分类下拉、数组增删、badge/demoNote/sortOrder/leadTimeDays，PATCH 仅变更字段且不含 slug/images/skus）→ 无修改不发送 PATCH；新增本地 SKU `sku-0ec384de4989`（`88.50` → `8850` 分、`pickup`/`local_delivery`、`trackInventory=false`）→ 重复 code 409「SKU 编码已存在」→ 新增快递库存 SKU `sku-26c60005d756`（`128.00` → `12800` 分、`express`、`trackInventory=true`、`initialStock=5`，库存接口返回 5）；通过真实后端构造错误通道状态验证编辑 SKU 后端 422「SKU 的履约方式必须与商品销售通道兼容（local 对应 pickup/local_delivery，express 对应 express）」在弹窗内显示且保留输入、不改已有成功状态，随后恢复；定制项编辑器创建 `plaque_text`（text：maxLength=12、默认值长度即时校验、group=cake）与 `candle_set`（choice：classic 0 分 / gold 350 分、value 正则即时校验、默认项 classic、增删 choice、上移/下移），PUT 请求体字段按类型裁剪并验证后端返回有序 2 项；重新打开验证深拷贝、已有 id/value 只读、移除项确认取消不保存不污染后端；快递 SKU 创建 `gift_note` 后整体保存空数组（确认弹窗说明只停用模板、不影响历史订单、未完成购物袋按新规则试算），后端返回 `[]`；图片管理一次多选 2 张真实 PNG（逐个 `file` 上传、multipart boundary 自动生成、逐个结果与进度、`/media` 真实显示）→ 设主图并验证仅一张主图 → 取消主图由后端自动提升下一张 → 上移重排（PUT order 提交全部 imageIds，后端 sortOrder 归一化为 1..2）→ 设最终主图 → 编辑 altText（仅提交 altText）→ 移除非主图（确认文案说明只撤下展示、文件和历史订单保留，DELETE 返回完整商品，旧文件仍可访问 200）；错误上传 `invalid.svg`、伪装 `fake.png`、超限 `too-large.png` 分别显示后端真实 422/413 原因（「仅支持 JPEG、JPG、PNG、WebP 格式的真实图片」「图片大小不能超过 5MB」）且不影响已成功图片；上架前公共详情 404、上架后公共分类/列表（local 与 express 各自只返回匹配履约 SKU）/详情 200 且 `imageUrl`、`images`、`skus`、`customizations` 与后台一致；停用分类后公共导航隐藏、公共详情 404、按停用分类筛选 422，重新上架被后端 422「商品所属分类已停用，不能上架该商品」拒绝且开关不乐观改变；重新启用分类后可上架；最后停用测试商品与测试分类；校验所有写请求体字段（无只读元数据、无 `stockQuantity`、上传非 JSON）。
  - **旧功能回归 10 步**：四个正式商品名称/价格/badge/SKU/定制项加载正常，旧商品回退本地演示插画；`莓好时光` badge 临时修改并恢复（PATCH 仅 `{ badge }`，恢复后与初始快照逐字段一致）；`柠檬云朵` 下架/重新上架（期间公共详情 404，恢复后 200 且数据一致）；旧 SKU 编辑弹窗回填（`238.00` 元 / 2 件 / pickup+local_delivery / 4 项定制摘要）、无修改不 PATCH、定制项编辑器加载 4 项且原有 id 只读、未保存任何修改；旧商品图片管理空状态；旧订单详情 `XNWB-261224-MP8J25S94K` 正常加载（商品行数量与后端一致，无 imageUrl 的旧订单回退 imageKey 插画）；产能与库存页：SKU 日产能下拉出现新商品 SKU 并标记「［库存管理］」，可售库存页显示新库存 SKU 库存 5，`trackInventory=false` 的 `berry-6in` 不再请求库存接口（库存 GET 请求数 = `trackInventory=true` 的 SKU 数）；新标签页登录守卫/redirect/sessionStorage/刷新保持/退出清除本地会话/退出后守卫拦截。
  - **390px 移动端 9 步**：分类页、商品页、新建分类、新建商品（含空表单错误反馈）、编辑商品、新增/编辑 SKU、定制项编辑器、图片管理（含真实 SVG 422 错误反馈）；全部弹窗宽度 366px（left=12、right=378、viewport=390），弹窗 body 内容宽 332px 与 clientWidth 一致无横向溢出，页面整页 `scrollWidth ≤ innerWidth + 1`；商品页与分类页初次请求各 1 次不重复；无非预期控制台错误或 `pageerror`。
  - **控制台**：主流程仅出现 7 条预期的后端 4xx 浏览器资源日志（分类 409、SKU 409、履约 422、图片 422×2、图片 413、分类停用上架 422），移动端 1 条预期图片 422 资源日志；应用层无异常日志、无 `pageerror`。
- **验收产生的测试记录（未物理删除）**：
  - 最终验收分类：`admin-accept-20261227114207`（名称「后台商品验收分类 20261227114207」，已停用，排序 89，商品数 1）。
  - 最终验收商品：`p-f5de038e6b4e` / slug `admin-accept-gift-20261227114207`（名称「后台商品验收 · 暖焙礼盒 20261227114207」，已停用；分类已停用）。
  - SKU：`sku-0ec384de4989`（`SY-ACCEPT-20261227114207-L`，8850 分，本地鲜作，`trackInventory=false`，定制项 2 项）；`sku-26c60005d756`（`SY-ACCEPT-20261227114207-E`，12800 分，全国快递，`trackInventory=true`，库存记录 5 件，定制项已保存为空数组）。
  - 图片：保留主图 id `9` `/media/products/638561ed2b3443c94481dc28c098d49b.png`（PNG 80×60，145 B，排序 1）；已从商品展示移除 id `8` `/media/products/7dc9a3df735817b11f9e880e61041ca4.png`（PNG 96×72，172 B，移除前 altText 改为「验收图片一（已编辑说明）」；磁盘文件仍可访问 200，但不在商品 images 中）。
  - 验收脚本迭代过程中留下的早期失败尝试记录（均为后台商品验收命名、均已停用）未物理删除：分类 `admin-accept-20261227113412`、`...113504`、`...113622`、`...113711`、`...113907`、`...114041`，以及对应的 5 个已停用验收商品（时间戳同上）。本轮未修改现有四款正式演示商品与既有后端验收临时商品数据，未直接修改后端、MySQL 或顾客端任何文件。

### 已知限制与备注

- Element Plus 为全量引入（`app.use(ElementPlus)` + `element-plus/dist/index.css`），首屏主包约 1 MB（gzip 约 340 kB）；若后续需要更小体积，可改为按需自动导入。
- 联调与错误验证期间浏览器控制台会出现预期的后端 4xx `Failed to load resource` 网络日志（应用层已转换为可读错误展示）；正常成功流程无控制台错误。
- 库存页签现在依据 `trackInventory` 跳过非库存 SKU 的库存探测；若旧接口未返回该字段仍保持原 404 兜底逻辑。
- 订单列表/详情的预约日期直接使用后端业务日期字符串 `YYYY-MM-DD` 与星期；时间戳按浏览器本地时区展示；产能与库存的“今天”固定按 `Asia/Shanghai` 计算。
- 若并发修改分类/商品/定制项/图片或产能库存，后端是最终裁决方；前端在保存前做字段与准备检查、在各操作期间加锁防止并发提交，提交失败原样展示后端原因。
