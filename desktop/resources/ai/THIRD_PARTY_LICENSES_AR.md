# مراجعة تراخيص مكونات Bakry AI

| المكوّن | الترخيص | وضع HF40 |
|---|---|---|
| DigitalAhmed V3 Q4_K_M GGUF | Apache-2.0 وفق بطاقة Hugging Face | يُجلب من commit ثابت، وتُتحقق بصمة SHA-256 للملف الخام، ويُضمّن داخل حزم Windows x86/x64. تُرفق نسخة الترخيص. |
| llama.cpp Windows 7 compatibility source fork | MIT وفق ملف LICENSE في commit المثبت | يُبنى من المصدر ويُضمّن محركه في حزم x86/x64. تُرفق نسخة MIT مع كل runtime. |
| llama.cpp الرسمي build b13641 | MIT | لم يعد هو runtime الافتراضي في HF40؛ محفوظ في سجل الموارد السابق. |
| Whisper.cpp | MIT | غير مضمّن في HF40. |
| نماذج Whisper | حسب بطاقة كل نموذج | غير مضمّنة. |
| Piper | GPL-3.0-or-later، ولكل صوت ترخيص خاص | غير مضمّن. |

## إشعارات وإعادة توزيع

- DigitalAhmed: `models/LICENSE-DigitalAhmed-Apache-2.0.txt` و`models/NOTICE-DigitalAhmed.txt`.
- llama.cpp fork: `runtimes/<target>/LICENSE-LLAMA-CPP-MIT.txt`.
- بصمات ملفات التشغيل والنموذج محفوظة في ملفات manifest المصاحبة لكل resource.

مستودع محرك Windows 7 هو fork مجتمعي غير رسمي، وليس إصدارًا رسميًا من ggml. يُستخدم مصدره المثبت فقط، ويُعاد بناء الملفات التنفيذية داخل CI بدل أخذ binary منشور من طرف ثالث. فحص الواردات والـPE جزء من التحقق، لكنه لا يثبت توافق كل جهاز فعلي أو يقدم رأيًا قانونيًا مستقلًا.
