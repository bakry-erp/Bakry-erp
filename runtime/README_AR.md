# ملفات متطلبات التثبيت غير المتصل

لا تُضمّن ملفات EXE الخاصة بمتطلبات Microsoft داخل مستودع Git حتى لا يصبح حجم المصدر ضخمًا. تقوم GitHub Actions بتنزيلها عند البناء، ثم تتحقق من توقيع Authenticode واسم الناشر Microsoft قبل إدراجها داخل Setup.exe.

للبناء اليدوي، ضع الملفين التاليين داخل هذا المجلد:

- `NDP48-x86-x64-AllOS-ENU.exe` — Microsoft .NET Framework 4.8 Offline Installer: `https://go.microsoft.com/fwlink/?LinkId=2088631`
- `MicrosoftEdgeWebView2RuntimeInstaller.exe` — WebView2 Evergreen Standalone Installer. x64: `https://go.microsoft.com/fwlink/p/?LinkId=2124701`، وx86: `https://go.microsoft.com/fwlink/p/?LinkId=2099617`.

يجب أن يكون مثبت WebView2 بنفس معمارية نسخة Bakry ERP. في Windows 7 يثبت Microsoft آخر إصدار متوافق متاح لهذا النظام، وهو WebView2 109؛ وهو إصدار قديم لا يتلقى تحديثات أمنية مستقبلية.

لا تستخدم WebView2 Bootstrapper الصغير بدل Standalone Installer في ملف Setup؛ لأن المطلوب أن يعمل التثبيت دون اتصال بالإنترنت.
