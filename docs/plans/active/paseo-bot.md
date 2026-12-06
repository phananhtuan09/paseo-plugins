# Paseo Bot · Spec tính năng

Status: spec v1 đã chốt qua 4 vòng Grill ngày 2026-12-03, bổ sung quy tắc làm việc chung cùng ngày; phase 1 đã được triển khai trong PR #7 (`feat/paseo-bot`), bằng chứng chạy thật ở `docs/testing/evidence/paseo-bot/`.
Quyết định cốt lõi được ghi ở `docs/DECISIONS.md`, mục "Paseo Bot v1 scope".
File này liệt kê đầy đủ từng tính năng đã chốt và phần để sau.

## Mục tiêu

Plugin `paseo-bot` cho phép tạo các bot cá nhân trong Paseo: mỗi bot có instructions, provider/model, memory, skill riêng và routine chạy theo lịch.
Đây là bản gọn theo thói quen của chủ dự án, lấy cảm hứng từ [oliexe/paseo-bots](https://github.com/oliexe/paseo-bots), không làm lại đủ tính năng của bản đó.

## Ràng buộc

- Plugin id `paseo-bot`, tên hiển thị "Paseo Bot".
- `requirements.paseo` là Paseo 0.18 trở lên.
- Bot chỉ chạy trên host đã cài plugin.
- Không dùng dịch vụ bên ngoài.

## Tính năng v1

### Bot

- Tạo bot từ trang trắng, gồm tên, instructions, provider, model và approval mode.
- Bot dùng được mọi provider đang bật trên Paseo.
- Sửa cài đặt bot (instructions, model, approval mode, skill) chỉ áp dụng cho chat mới; chat đang mở giữ cài đặt cũ.
- Archive bot: bot bị ẩn khỏi danh sách nhưng vẫn xem được qua bộ lọc "Đã archive", mọi routine của bot tạm dừng, khôi phục được.
- Xoá hẳn bot: phải archive trước và phải xác nhận.
  Khi xoá thì mất memory, skill, routine và avatar của bot; các chat cũ vẫn nằm trong lịch sử agent của Paseo.
- Nếu provider của bot bị tắt hoặc không còn: bot hiện cảnh báo, nút New chat bị khoá, và các lượt routine được ghi là lỗi trong lịch sử chạy.

### Chat và nơi bot làm việc

- Sidebar của Paseo có một mục "Bots" mở màn hình danh sách bot.
- Mục "Bots" có một icon trạng thái tổng hợp của mọi bot (không dùng chữ): đang chạy, chờ duyệt, cần trả lời, lỗi.
- Chỉ bot được ghim (nút ghim trong danh sách bot) mới có dòng riêng dưới "Bots", nhóm này thu gọn được; dòng "N bot khác" mở danh sách đầy đủ.
  Bấm tên bot đã ghim thì hiện 5 session gần nhất, mỗi session có icon trạng thái; bấm session thì mở chat đó.
- Khi chat của bot xong một lượt, lỗi hoặc chờ duyệt quyền, plugin gửi thông báo Paseo, bấm vào mở đúng chat đó.
- Mỗi bot mở rộng ra để thấy các thread, xếp theo hoạt động gần nhất, có trạng thái đang chạy, chờ duyệt hoặc xong.
- "New chat" tạo một agent Paseo và mở bằng giao diện agent sẵn có của Paseo; plugin không tự dựng giao diện chat.
- Archive một chat sẽ archive agent tương ứng trong Paseo.
- Mỗi bot có thư mục làm việc riêng do plugin quản lý, không gắn với project nào.
- Các chat của cùng một bot dùng chung thư mục làm việc đó.
- Workspace của bot bị ẩn khỏi sidebar coding của Paseo.
- Quyền dùng công cụ Paseo (mở agent khác, tạo schedule, dùng browser) theo cài đặt chung của Paseo; không có công tắc riêng cho từng bot.

### Quy tắc làm việc chung

Mục tiêu là bot tự làm từ đầu đến cuối và tự sửa lỗi mà không phải hỏi lại người dùng.

- Plugin giữ một bộ quy tắc làm việc dùng chung cho mọi bot và nạp vào mọi chat.
  Cài đặt bot hiển thị bộ quy tắc này ở dạng chỉ đọc.
  Sửa bộ quy tắc thì mọi bot cùng được cập nhật.
- Mỗi chat được nạp 4 lớp: quy tắc làm việc chung, `SOUL` của bot (vai trò, phong cách), `MEMORY.md`, và skill (đọc khi cần).
- Trước khi làm, bot xác định thế nào là xong và sẽ kiểm tra bằng gì, và chỉ nói ra khi việc có nhiều bước hoặc tiêu chí chưa hiển nhiên.
- Bot kiểm tra kết quả bằng bằng chứng thật như output lệnh, file đã tạo hoặc link nguồn, không bằng lời tự khẳng định.
  Bot không được sửa test, nới tiêu chí hay bỏ bước kiểm tra để báo đạt.
  Cách kiểm tra cụ thể cho từng loại việc nằm trong skill.
- Bot hỏi theo 4 mức:
  - việc đảo ngược được và chỉ trong máy (đọc, sửa file, chạy test): cứ làm, không hỏi;
  - việc tự tìm ra hoặc tự quyết hợp lý được: tự quyết và ghi rõ giả định trong báo cáo;
  - lựa chọn chỉ người dùng quyết được (sở thích, chi tiền, yêu cầu mâu thuẫn): hỏi gộp một lần;
  - việc không đảo ngược được hoặc ra bên ngoài (xoá, gửi, push, thanh toán) mà người dùng chưa yêu cầu, hoặc thiếu thông tin không tự tìm được: dừng và hỏi.
    Nếu chính người dùng yêu cầu việc đó thì bot làm luôn, không hỏi lại, và báo rõ đã xoá hoặc gửi gì.
- Bot giữ nguyên nội dung của người dùng (ghi chú, dữ liệu, văn bản trong file), không tự dịch hay viết lại khi không được yêu cầu.
- Khi sửa lỗi, nếu cùng một lỗi lặp lại thì bot phải đổi giả thuyết.
  Sau 3 hướng sửa không thành, bot dừng và báo thất bại, kèm lỗi, những gì đã thử và gợi ý bước tiếp.
- Việc có thao tác (sửa file, chạy lệnh, tra cứu) kết thúc bằng 3 phần: Kết quả, Đã kiểm tra bằng gì, Chưa kiểm được / rủi ro.
  Việc nhỏ thì mỗi phần một dòng, bỏ phần rủi ro khi không có gì; câu hỏi thường thì trả lời thẳng.
- Bot không tự tạo Paseo schedule hay heartbeat; khi người dùng muốn việc định kỳ, bot tự tạo routine của mình qua các tool `routine_*`, chạy thử một lần, chờ lượt chạy thử xong và đọc kết quả rồi mới báo, trừ khi lượt chạy làm việc không đảo ngược được hoặc ra bên ngoài.
- Khi bot tự mở agent hoặc session khác, bot chờ nó xong, đọc trạng thái và kết quả, coi lỗi hoặc permission đang treo là việc phải sửa hoặc báo, và không báo xong trước khi kiểm tra output thật.
- Approval mode mặc định của bot mới là Auto nếu provider có mode này; quy tắc hỏi theo 4 mức là lớp dặn bổ sung.

### Avatar

- Avatar pixel đối xứng sinh từ seed, màu theo theme đang dùng, có nút Reroll để đổi seed.
- Desktop và web chọn được file ảnh từ máy làm avatar; mọi client, kể cả mobile, dán được URL ảnh.
- Ảnh upload được thu về 256×256 và lưu trên host, nên mọi thiết bị thấy cùng một avatar.

### Memory

- Mỗi bot có một file `MEMORY.md` trong thư mục làm việc của nó.
- Bot tự ghi vào `MEMORY.md` khi thấy điều đáng nhớ (sở thích, thông tin về người dùng, quy ước làm việc), và ghi khi người dùng bảo "nhớ điều này".
  Khi người dùng nêu một sở thích hay quy tắc lâu dài ("từ giờ", "lần sau", "luôn luôn"), bot ghi vào `MEMORY.md` ngay trong lượt đó.
- Cuối system prompt có một đoạn nhắc ngắn: ngôn ngữ trả lời theo memory hoặc Soul nếu có đặt, lưu sở thích lâu dài trước khi trả lời, và ghi script mới vào memory trước khi báo cáo.
- Mỗi chat mới được nạp sẵn tối đa 200 dòng đầu hoặc 24 KB của `MEMORY.md`.
- `MEMORY.md` giữ thông tin về người dùng, sở thích, quy tắc, bài học ngắn và mục "Topic files"; chi tiết theo chủ đề nằm trong `memory/<chủ-đề>.md`, mỗi file có một dòng trong "Topic files" ghi nội dung và khi nào cần đọc.
- Khi `MEMORY.md` vượt giới hạn, chat mới được báo để bot tách bớt sang topic file trước khi trả lời.
- Cài đặt bot có tab Memory để xem và sửa trực tiếp `MEMORY.md`.
- Tab Memory cảnh báo khi file vượt giới hạn nạp.
- Nếu file vừa bị thay đổi trong lúc người dùng đang sửa, nút Lưu báo xung đột thay vì ghi đè.
- Bot chỉ ghi điều người dùng nói ra hoặc điều đã kiểm chứng, không ghi suy đoán.
- `MEMORY.md` có mục "Bài học".
  Khi xong một task có lỗi đã sửa và đã kiểm chứng, bot ghi một dòng ngắn theo dạng "lỗi X do Y, sửa bằng Z".

### Skill riêng của bot

- Cài đặt bot có tab Skills để tạo, sửa và xoá skill (tên, mô tả khi nào dùng, nội dung `SKILL.md`).
- Tab Skills liệt kê các skill có sẵn trên máy, ví dụ trong `~/.claude/skills/`, và tick chọn thì skill được copy vào bot.
  Bản copy độc lập với bản gốc: sửa bên này không ảnh hưởng bên kia.
- Bot vẫn thấy skill global của provider; skill riêng được cộng thêm.
- Quy trình nhiều bước mà người dùng dặn làm theo lần sau được bot lưu thành skill bằng `skill_save`, không lưu vào memory.
- Skill được đặt ở đúng chỗ provider tự đọc trong thư mục làm việc của bot.
  Với provider không hỗ trợ skill, danh sách skill và đường dẫn được đưa vào instructions.

### Log và báo lỗi plugin

- Plugin ghi audit log mỗi ngày một file `<daemon home>/paseo-bot/logs/<ngày>.jsonl`, giữ 30 ngày: mở và tạo chat, lượt chạy routine và đổi trạng thái, tool bot gọi, thay đổi từ app, và lỗi kèm stack và mã `err_…`; không ghi nội dung memory hay skill.
- Lỗi không lường trước trong tool hiện với bot dạng `paseo-bot plugin error <mã>`; bot không lách bằng cách sửa file của plugin mà gọi `report_plugin_bug`, ghi vào `<daemon home>/paseo-bot/bug-reports.md`.
- Lỗi do bot gọi sai (input sai, id không có, bot đã archive) vẫn trả về bình thường để bot tự sửa.

### Routines

- Routine gồm tên, prompt (tin nhắn đầu tiên của mỗi lượt chạy) và lịch, được tạo và sửa trong giao diện cài đặt bot hoặc do bot tự làm trong chat.
- Mỗi chat của bot có các tool `routine_list`, `routine_save`, `routine_set_paused`, `routine_delete`, `routine_run_now` và `routine_runs` cho routine của chính bot đó, và các tool `skill_list`, `skill_get`, `skill_save`, `skill_delete` cho skill của bot.
- Bot tự sửa memory, skill và routine của mình mà không hỏi; tên, Soul, model, approval mode và work protocol do người dùng chỉnh trong cài đặt bot.
- Bot không gọi LLM hay agent CLI khác (như `claude -p`) từ script hoặc routine để làm việc nó tự làm được; cần model khác thì bảo người dùng đổi model của bot.
- Ở mọi task, bot tự tách phần xác định sẽ còn lặp lại (lấy dữ liệu, parse, lọc, định dạng, thao tác file, kiểm tra) thành script đã chạy thử trong `scripts/`, dùng lại script có sẵn, ghi script vào memory, và chỉ dùng model cho phần cần suy luận; không viết script cho việc làm một lần. Prompt của routine chạy script rồi chỉ làm phần suy luận.
- Routine luôn chạy bằng model của bot.
- Kiểu lịch:
  - cron, có preset như "Ngày thường 9:00", tự nhập được biểu thức, và chọn được múi giờ IANA;
  - lặp cố định mỗi 1 đến 1440 phút;
  - chạy một lần.
- Mỗi lượt chạy tạo một chat mới nằm dưới bot đó.
- Bỏ qua lượt chạy mới nếu lượt trước vẫn đang chạy hoặc đang chờ duyệt quyền.
- Có pause/resume, chạy ngay, dừng lượt đang chạy và xem lịch sử chạy.
- Khi một lượt chạy gặp việc bắt buộc phải hỏi, bot dừng ở bước đó và ghi câu hỏi vào chat của lượt chạy; lịch sử chạy hiện trạng thái "Cần trả lời".
- Khi một lượt chạy xong hoặc lỗi, kết quả chỉ hiện trong lịch sử chạy và danh sách chat; thông báo đẩy để Paseo tự xử lý như với agent thường.

## Ngoài phạm vi v1 (phase 2)

- Teams và Chief of Staff giao việc cho các bot khác: đã chốt spec, xem `docs/plans/active/paseo-bot-chief.md`.
- Thư viện Skills và MCP dùng chung, bật riêng cho từng bot.
- Import skill từ GitHub.
- `/learn`: bot tự viết lại việc vừa làm thành skill.
- Bot đề xuất skill mới vào danh sách chờ người dùng duyệt.
- Dọn và gộp trùng memory định kỳ.
- Bot giao việc code dài cho một agent Paseo trong workspace của project rồi theo dõi agent đó.
- Nhật ký hằng ngày các cuộc chat.
- Lịch sử thay đổi memory và Undo.
- Routine kích hoạt bằng webhook.
- Gom kết quả các lượt chạy về một chat cố định ("Post results to").
- Mẫu vai trò dựng sẵn khi tạo bot.
- Import/export bot ra file và lịch sử cài đặt của bot.

## Không làm

- Connected apps qua Composio, vì cần dịch vụ bên ngoài.
- Giao diện chat riêng (thẻ tương tác, lưu tin nhắn, nháp trả lời); chat dùng giao diện agent của Paseo.
- Tuỳ chọn Host để bot chạy trên máy khác.
