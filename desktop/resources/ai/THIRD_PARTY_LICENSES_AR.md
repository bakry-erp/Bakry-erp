# مراجعة تراخيص مكونات Bakry AI

| المكوّن | الترخيص | وضع HF40 |
|---|---|---|
| DigitalAhmed V3 Q4_K_M GGUF | Apache-2.0 وفق بطاقة Hugging Face | النموذج الافتراضي المضمّن داخل مثبتات Windows 7/10/11 x86/x64، بحجم منشور يقارب 398MB. تُتحقق بصمة الملف الخام قبل إعادة التوزيع، ويُرفق نص الترخيص والإشعار. |
| Nawah-50M-RAG-Support-2K Q8_0 GGUF | Apache-2.0 وفق بطاقة Hugging Face | مرجع/مرشح اختياري غير مضمّن في حزم HF40 الحالية. |
| llama.cpp Windows 7 compatibility source fork | MIT وفق ملف LICENSE في commit المثبت | يُبنى من المصدر ويُضمّن محركه في حزم x86/x64. يُرفق ملف MIT مع كل runtime. |
| llama.cpp الرسمي build b13641 | MIT | مرجع تاريخي، غير مستخدم في HF40. |
| Whisper.cpp | MIT | غير مضمّن في HF40. |
| نماذج Whisper | حسب بطاقة كل نموذج | غير مضمّنة. |
| Piper | GPL-3.0-or-later، ولكل صوت ترخيص خاص | غير مضمّن. |

## إشعارات وإعادة توزيع

- DigitalAhmed: `models/LICENSE-DigitalAhmed-Apache-2.0.txt` و`models/NOTICE-DigitalAhmed.txt`.
- llama.cpp fork: `runtimes/<target>/LICENSE-LLAMA-CPP-MIT.txt`.
- Nawah: غير مضمّن في الحزمة الافتراضية.
- بصمات ملفات التشغيل والنموذج محفوظة في ملفات manifest المصاحبة لكل resource.

مستودع محرك Windows 7 هو fork مجتمعي غير رسمي، وليس إصدارًا رسميًا من ggml. يُستخدم مصدره المثبت فقط، ويُعاد بناء الملفات التنفيذية داخل CI بدل أخذ binary منشور من طرف ثالث. فحص الواردات والـPE جزء من التحقق، لكنه لا يثبت توافق كل جهاز فعلي أو يقدم رأيًا قانونيًا مستقلًا.
