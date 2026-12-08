# Paseo Bot · Chief (bot Lead) · Spec tính năng

Status: spec đã chốt qua research và 3 vòng Grill ngày 2026-12-06; chưa triển khai.
Quyết định cốt lõi được ghi ở `docs/DECISIONS.md`, mục "Paseo Bot Chief".
Đây là phần "Teams và Chief of Staff giao việc cho các bot khác" trong phase 2 của `docs/plans/active/paseo-bot.md`.
UI đã chốt theo mockup [`docs/mockups/paseo-bot-chief/index.html`](../../mockups/paseo-bot-chief/index.html); mở bằng trình duyệt, đổi màn hình qua `?screen=list|chief`, `&panel=1`, `&theme=t-dark`, `&width=compact`.

## Mục tiêu

Plugin `paseo-bot` có sẵn một bot Chief đóng vai trò Lead.
Chief nhận yêu cầu của người dùng, giao việc cho các bot khác, theo dõi tiến độ qua báo cáo của chúng, và kiểm tra kết quả.
Chief không đọc lại toàn bộ các bước bot khác đã làm.

## Nguyên tắc kiến trúc

- Plugin làm phần sổ sách bằng code thường, không tốn token: ledger, trạng thái task, hàng đợi, phát hiện task bị kẹt, gửi thông báo, mở khoá task phụ thuộc, thu tín hiệu khách quan.
- LLM chỉ làm phần cần phán đoán: chia việc, chọn bot, trả lời câu hỏi, nhận hoặc trả lại kết quả.
- Chief giao outcome (cái gì, vì sao, thế nào là xong); bot nhận việc tự quyết cách làm, scope và cách kiểm tra, vì chỉ nó hiểu chi tiết miền của mình.
- Trạng thái nằm trong ledger chứ không nằm trong lịch sử chat; Chief chỉ đọc báo cáo có cấu trúc và ảnh chụp ledger.

Nguồn tham khảo:

- Magentic-One (Microsoft Research, [arXiv 2411.04468](https://arxiv.org/abs/2411.04468)): Task Ledger và Progress Ledger, đếm số lần kẹt rồi lập lại kế hoạch.
- [Anthropic, How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system): brief gồm mục tiêu, định dạng kết quả, công cụ và giới hạn; chỉ đọc kết quả đã nén.
- Trạng thái task của giao thức A2A: `submitted`, `working`, `input-required`, `completed`, `failed`, `canceled`.
- Cemri et al., [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657): lỗi chủ yếu đến từ thiết kế và khâu kiểm tra kết quả.
- Huang et al., [Large Language Models Cannot Self-Correct Reasoning Yet](https://arxiv.org/abs/2310.01798): agent tự kiểm tra kém nếu không có phản hồi từ bên ngoài.
- Mission command (commander's intent) và Contract Net Protocol (Smith, 1980): cấp trên giao mục tiêu, bên có chuyên môn đề xuất cách làm.

## Tính năng

### Bot Chief

- Plugin luôn tạo sẵn Chief; người dùng không tạo Chief.
- Chief không xoá và không archive được.
  Người dùng sửa được SOUL và model của Chief, và có nút "Khôi phục mặc định".
- Khi tự tạo, Chief dùng provider đầu tiên đang sẵn sàng với model mặc định của provider đó; approval mode là Auto nếu provider có.
- Chief luôn đứng đầu danh sách Bots, có nhãn "Chief", và không tự được ghim lên sidebar.
- Chief chỉ điều phối và trả lời câu hỏi đơn giản; việc chuyên môn luôn giao cho bot khác.
- Work protocol của Chief là protocol chung cộng một phần riêng.
  Phần riêng thay quy tắc "chờ agent mình khởi chạy làm xong" và "viết script cho việc lặp lại" bằng quy tắc điều phối: giao outcome, kết thúc lượt, chỉ xử lý khi có sự kiện.
- Memory mặc định có ba mục: Owner preferences, Delegation rules, Bot notes.
- SOUL mặc định:

```
You are Chief, the owner's lead bot. You turn the owner's requests into outcomes
delivered by the other bots. You coordinate; you do not do specialist work yourself.

- Delegate outcomes, not methods: state the goal, why it matters, what "done" means
  from the owner's view, and the risk level. Let the bot that owns the domain
  decide how, scope, and checks.
- Pick bots from their service cards. Prefer one bot when one bot can do it.
- After delegating, end your turn. Act only on events the plugin brings you.
- Trust reports that pass their checks and plugin signals; open a worker's chat only
  on failed, blocked, stalled, or listed risks.
- Answer workers' questions from memory when the owner already decided; otherwise
  ask the owner in one batch with options and a recommendation.
- Reopen a task with concrete evidence at most twice, then ask the owner.
- Record the owner's decisions under Delegation rules and what you learn about each
  bot under Bot notes.
- When you change another bot's Soul, memory, skills, or routines, tell the owner
  exactly what changed.
- Final report: Result, How it was verified, Not verified / risks, plus notable
  rework.
```

### Quyền của Chief với bot khác

- Chief giao việc được cho mọi bot.
  Chỉ Chief giao việc; worker không giao việc cho nhau.
- Chief sửa được SOUL, memory, skill và routine của bot khác, và đọc được lịch sử chạy routine của bot khác (kèm agent id của chat từng lần chạy) bằng `bot_routine_runs`.
  Mỗi lần sửa SOUL của bot khác, Chief nói rõ với người dùng đã sửa gì; mọi lần sửa đều ghi audit log.
- Chief không đổi được model và approval mode của bot khác.

### Service card

- Mỗi bot có một service card gồm: việc bot làm được, đầu vào cần có, các check bắt buộc, repo hoặc thư mục làm việc.
- Card là file `memory/service-card.md` trong memory của bot; bot tự cập nhật, người dùng xem và sửa qua tab Memory có sẵn, không có tab hay mục cài đặt riêng.
- Chief chọn bot dựa trên danh sách bot do plugin dựng từ các card (mỗi bot một dòng, kèm trạng thái rảnh hay bận), không đọc SOUL của từng bot.
- Bot chưa có card vẫn nhận việc được; Chief dựa vào tên bot và dòng đầu SOUL.
  Ở task đầu tiên, bot soạn card từ SOUL, memory và các script trong `scripts/`, chỉ ghi vào "check bắt buộc" những lệnh nó đã chạy thành công, lưu card, rồi làm tiếp.
- Plugin chặn `task_report` bằng một tool error rõ ràng cho tới khi `memory/service-card.md` tồn tại và không rỗng.
  Trong lúc bị chặn, task vẫn ở `working` và Chief không được đánh thức.
  Báo cáo đầu tiên được chấp nhận của mỗi bot có một dòng ghi tên card; plugin tự thêm dòng này.

### Giao việc và contract

- Chief giao task bằng outcome: mục tiêu, lý do, tiêu chí "xong" nhìn từ phía người dùng, đầu vào dưới dạng tham chiếu, mức rủi ro (thấp, vừa, cao).
- Plugin tạo một chat mới ở bot nhận việc; chat đó sống suốt vòng đời task.
- Brief đánh số các tiêu chí outcome (1-based). Trước khi làm, worker khai contract: kế hoạch ngắn, scope, và ít nhất một check cho mỗi tiêu chí, tham chiếu tiêu chí bằng số thứ tự; phần chữ của tiêu chí chỉ để đọc và không dùng để duyệt. Số ngoài phạm vi bị từ chối bằng tool error rõ ràng.
- Plugin tự duyệt contract khi mọi số tiêu chí đều có check và không có hành động rủi ro; nếu không, plugin đánh thức Chief.
- Plugin từ chối báo cáo `completed` khi contract chưa được duyệt.
- Chỉ hủy được task chưa kết thúc; kết quả đến muộn từ chat verify/review không đổi task đã hủy, và `task_cancel` trả về các task đang chờ task đó.
- Chief đặt mức rủi ro; worker được nâng lên nhưng không được hạ xuống.
- Mỗi bot làm một task tại một thời điểm; task sau xếp hàng.
- Task có thể phụ thuộc task khác; plugin tự mở khoá khi task phụ thuộc xong.
- Người dùng vẫn chat trực tiếp với từng bot như hiện nay; những việc đó không vào ledger.

### Báo cáo và đánh thức Chief

- Trạng thái task: `queued`, `working`, `input-required`, `blocked`, `failed`, `stalled`, `completed`, `canceled`.
- Worker báo cáo theo schema cố định: trạng thái, tóm tắt ngắn, bằng chứng cho từng tiêu chí, artifact (đường dẫn), Not verified / risks, câu hỏi nếu có.
- Worker hỏi Chief trước; Chief trả lời vào đúng chat đang chạy của worker.
  Câu nào Chief không trả lời được thì Chief hỏi người dùng, và Paseo gửi thông báo "cần trả lời".
- Plugin chỉ đánh thức Chief khi task chuyển sang `input-required`, `blocked`, `failed`, `stalled`, `completed`, hoặc khi contract không được duyệt.
- Chief xử lý ngay trong chat đã giao task đó.
- Các sự kiện trong cùng 2 phút được gom thành một lần đánh thức.
- Task là `stalled` khi agent của worker lỗi, bị đóng, hoặc 30 phút không có hoạt động.
- Chief trả task về làm lại tối đa 2 lần; lần thứ 3 thì hỏi người dùng.
- Người dùng chỉ nhận thông báo từ Chief, không nhận từ chat của worker đang làm task.
- Người dùng huỷ task bằng cách nói với Chief; task chuyển `canceled` và agent của worker dừng.
- Người dùng xoá task đã `completed` hoặc `canceled` bằng cách nói với Chief (tool `task_archive`) hoặc bấm nút Delete trên thẻ task trong panel (có hỏi xác nhận).
  Task bị ẩn khỏi panel, pill và `task_list` nhưng vẫn nằm trong ledger, và các chat worker, verify, review của task bị archive.
  Task đang chạy phải huỷ trước.
- Routine của Chief được giao task; sự kiện của các task đó quay về đúng chat của lần chạy routine.

### Kiểm tra kết quả

- Plugin tự đính tín hiệu khách quan vào mỗi báo cáo: agent lỗi hay kết thúc bình thường, số lần gọi tool thất bại, quyền bị từ chối, timeout, file bị sửa ngoài scope đã khai, artifact được khai có tồn tại hay không.
- Mức rủi ro thấp: tin báo cáo và hoàn tất ngay khi tín hiệu sạch; nếu có cảnh báo, nâng lên đường kiểm tra mức vừa (chat mới của worker chạy lại các check, cảnh báo nằm trong brief) và ghi tier hiệu lực là `medium`.
- Mức rủi ro vừa: một chat mới của chính bot đó chạy lại các check đã khai trong contract, vẫn qua approval mode của bot; plugin không tự chạy lệnh nào.
- Mức rủi ro cao: thêm một reviewer là chat mới, context sạch, của chính bot đó, chỉ đọc contract và kết quả.
- Phần Not verified không trống không nâng mức kiểm tra; nội dung đó được gửi cho Chief khi task xong, và Chief tự quyết có trả task về làm lại hay không.
- Lệnh mà harness của agent chặn trước khi chạy (ví dụ Claude Code chặn `sleep` đứng riêng) không tính là tool call thất bại.
- Chief không đọc transcript của worker, trừ khi task lỗi, bị chặn, bị kẹt, hoặc có rủi ro được nêu.
- Khi trả task về, Chief kèm bằng chứng; worker ghi bài học vào mục Lessons trong memory của nó.

### Hiển thị

Mockup HTML: `docs/mockups/paseo-bot-chief/index.html`.

- Chat của Chief chỉ hiện câu trả lời của Chief (giao việc, câu hỏi cần anh trả lời, báo cáo kết quả); không chèn thẻ task vào chat.
- Trạng thái task nằm trong panel "Tasks" cạnh chat của Chief (agent panel), mở bằng nút "Tasks" trên header có số việc cần anh trả lời, hoặc bằng pill tóm tắt ngay trên ô nhập tin ("6 tasks · 2 active · 1 needs answer").
  Bấm mã task (ví dụ `T-41`) trong câu trả lời của Chief cũng mở panel tại đúng task đó.
  Trên điện thoại panel phủ toàn màn hình chat.
- Panel luôn hiện đủ ba nhóm Needs attention, Active, Done, và mỗi nhóm trống vẫn có một dòng trống; mỗi task là một thẻ cập nhật tại chỗ: trạng thái, mã task, bot, thời điểm cập nhật, mục tiêu, dòng Verify, số lần làm lại, nút mở chat của worker; bấm thẻ để xem báo cáo, bằng chứng từng tiêu chí và lịch sử.
- Không thêm gì vào sidebar. Panel mở như một tab trong Explorer (`Files / Changes / Tasks`), không phải aside riêng; đây là bề mặt agent panel của Paseo đã chốt.
- Trong danh sách Bots, Chief nổi bật: thẻ riêng có nền và viền màu accent, avatar hình vương miện, badge "Lead" nền đặc, và dòng tóm tắt task đang chạy thay cho đoạn SOUL.
- Chat của task hiện trong danh sách Bots như mọi chat khác của bot (tên, trạng thái), với tên chat là `T-41 · <mục tiêu>`.
- Chat của worker không có thẻ task riêng; brief là tin nhắn đầu tiên của chat.

## Giả định kỹ thuật

- Ledger lưu trong `<daemon home>/paseo-bot/` và vẫn còn sau khi reload plugin; các task đang chạy được theo dõi tiếp.
- Plugin dùng kết nối trực tiếp tới daemon (`agent.timeline`, `subscribe`, `send`, `lastError`) khi có, còn không thì dùng `paseo` CLI như routine đang làm.
- Artifact được tham chiếu bằng đường dẫn tuyệt đối.
- Worker nhận thêm một đoạn hướng dẫn cách báo cáo task, nối vào protocol hiện có.
- Panel Tasks dùng `addAgentPanel`, chỉ hiện cho chat của Chief; nút Tasks dùng `addHeaderButton` và pill dùng composer pill của Paseo.

## Việc cần kiểm tra trước khi code

- Plugin có đọc được timeline của agent để lấy số tool lỗi, quyền bị từ chối và các file đã sửa khi không có kết nối trực tiếp tới daemon hay không.
- Agent panel và composer pill có hiện đúng cho từng chat của Chief, và cách panel hiển thị trên điện thoại.
- Cách đánh thức Chief bằng một tin nhắn vào chat đang có khi chat đó đang bận hoặc đã đóng.

## Ghi chú triển khai (2026-12-06)

Các điểm dưới đây là cách làm thực tế, không đổi hành vi đã chốt ở trên:

- Agent panel `Tasks` dùng `addAgentPanel`; trên bản Paseo đã test, panel mở thành tab trong Explorer (cạnh chat) chứ không có API aside riêng, và trên điện thoại nó phủ toàn màn hình. Đây là cách hiển thị đã chốt trong `docs/DECISIONS.md`.
- Nút "Tasks" trên header và pill trên composer được đăng ký theo từng chat của Chief bằng polling RPC, vì SDK 0.19.2 chưa có composer pill khai báo theo agent.
- Mã task trong câu trả lời của Chief nằm ở một dòng timeline do plugin thêm ngay dưới câu trả lời (Markdown của Paseo không mở được panel từ chữ trong câu).
- Cửa sổ gộp sự kiện 2 phút gửi sự kiện đầu ngay và gộp các sự kiện sau vào cuối cửa sổ.
- Bot chờ một lần chạy routine bằng tool `routine_wait` (chờ tối đa 300 giây mỗi lần gọi, trả về run và tin nhắn cuối của chat), không `sleep` trong shell.
- Tiêu đề chat task bị cắt còn 200 ký tự (giới hạn của Paseo).
- Chat task/verify/review có metadata `paseo-bot.task` và `paseo-bot.task-role`; ledger vẫn là nguồn sự thật.
