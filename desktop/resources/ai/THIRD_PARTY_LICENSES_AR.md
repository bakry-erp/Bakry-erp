# مراجعة تراخيص مكونات Bakry AI

| المكوّن | الترخيص | وضع HF40 |
|---|---|---|
| Nawah-50M-RAG-Support-2K Q8_0 GGUF | Apache-2.0 وفق بطاقة Hugging Face | النموذج الافتراضي المضمّن، حجمه المنشور 57MB، وتتحقق بصمة الملف الخام قبل تضمينه في حزم Windows x86/x64. |
| DigitalAhmed V3 Q4_K_M GGUF | Apache-2.0 وفق بطاقة Hugging Face | مرشح تجريبي فقط؛ لا يدخل المثبتات لأن حجمه يتجاوز 300MB. يحتفظ المشروع بسكربت تقييم منفصل. |
| llama.cpp Windows 7 compatibility source fork | MIT وفق ملف LICENSE في commit المثبت | يُبنى من المصدر ويُضمّن محركه في حزم x86/x64. يُرفق ملف MIT مع كل runtime. |
| llama.cpp الرسمي build b13641 | MIT | مرجع تاريخي، غير مستخدم في HF40. |
| Whisper.cpp | MIT | غير مضمّن في HF40. |
| نماذج Whisper | حسب بطاقة كل نموذج | غير مضمّنة. |
| Piper | GPL-3.0-or-later، ولكل صوت ترخيص خاص | غير مضمّن. |

## إشعارات وإعادة توزيع

- Nawah: `models/LICENSE-Nawah-Apache-2.0.txt` و`models/NOTICE-Nawah-RAG.txt`.
- llama.cpp fork: `runtimes/<target>/LICENSE-LLAMA-CPP-MIT.txt`.
- DigitalAhmed trial: لا يُنزّل ولا يُوزّع ضمن حزمة البرنامج الافتراضية.
- بصمات ملفات التشغيل والنموذج محفوظة في ملفات manifest المصاحبة لكل resource.

مستودع محرك Windows 7 هو fork مجتمعي غير رسمي، وليس إصدارًا رسميًا من ggml. يُستخدم مصدره المثبت فقط، ويُعاد بناء الملفات التنفيذية داخل CI بدل أخذ binary منشور من طرف ثالث. فحص الواردات والـPE جزء من التحقق، لكنه لا يثبت توافق كل جهاز فعلي أو يقدم رأيًا قانونيًا مستقلًا.
