window.onerror = function(message, source, lineno, colno, error) {
    const errorDetail = `حدث خطأ في النظام:\n\nالرسالة: ${message}\nالملف: ${source}\nالسطر: ${lineno}\nالعامود: ${colno}\nالخطأ: ${error ? error.stack : ''}`;
    alert(errorDetail);
    console.error(errorDetail);
    return false;
};
