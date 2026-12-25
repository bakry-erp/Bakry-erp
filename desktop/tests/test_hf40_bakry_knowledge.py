from __future__ import annotations

from pathlib import Path

from desktop.backend.local_ai import LocalAIEngine


def test_program_knowledge_loader_selects_relevant_egyptian_guide_section(tmp_path):
    app_root = tmp_path / "app"
    guide = app_root / "desktop" / "resources" / "ai" / "knowledge" / "BAKRY_ERP_GUIDE_AR.md"
    guide.parent.mkdir(parents=True)
    guide.write_text(
        "# دليل محلي\n"
        "## المبيعات والفواتير\nإنشاء فاتورة نقدية أو بالتقسيط ومراجعة المقدم والمتبقي.\n"
        "## الخزينة والمحاسبة\nراجع دفتر القبض والصرف وميّز إجمالي المقبوضات عن رصيد الخزينة الختامي.\n"
        "## النسخ الاحتياطي والاستعادة\nأنشئ نسخة أمان وتحقق منها قبل الاستعادة.\n",
        encoding="utf-8",
    )
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    answer_context = engine._load_program_knowledge("ازاي اراجع رصيد الخزينة والقبض والصرف")
    assert "الخزينة والمحاسبة" in answer_context
    assert "إجمالي المقبوضات" in answer_context
    assert "المبيعات والفواتير" not in answer_context
    assert len(answer_context) <= 1600


def test_program_knowledge_loader_does_not_add_unrelated_help_to_general_questions(tmp_path):
    app_root = tmp_path / "app"
    guide = app_root / "desktop" / "resources" / "ai" / "knowledge" / "BAKRY_ERP_GUIDE_AR.md"
    guide.parent.mkdir(parents=True)
    guide.write_text(
        "# دليل محلي\n"
        "## نظرة عامة والتنقل\nالقائمة الجانبية تحتوي صفحات المعرض.\n"
        "## الصلاحيات\nتُحدد أزرار كل صفحة حسب صلاحية المستخدم.\n"
        "## الخزينة والمحاسبة\nراجع دفتر القبض والصرف وميّز إجمالي المقبوضات عن رصيد الخزينة الختامي.\n"
        "## الأقساط والتحصيل\nتحقق من العقد والقسط قبل تسجيل التحصيل.\n",
        encoding="utf-8",
    )
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    fallback = engine._load_program_knowledge("سؤال عام غير مرتبط بعنوان")
    assert fallback == ""

    short_help = engine._load_program_knowledge(
        "ازاي اراجع رصيد الخزينة والقبض والصرف", max_chars=800
    )
    assert "الخزينة والمحاسبة" in short_help
    assert len(short_help) <= 800


def test_program_knowledge_loader_caches_the_installed_local_guide(tmp_path):
    app_root = tmp_path / "app"
    guide = app_root / "desktop" / "resources" / "ai" / "knowledge" / "BAKRY_ERP_GUIDE_AR.md"
    guide.parent.mkdir(parents=True)
    guide.write_text("# دليل محلي\n## المبيعات\nخطوات البيع والتقسيط.\n", encoding="utf-8")
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    first = engine._load_program_knowledge("ازاي اعمل بيع")
    guide.unlink()
    second = engine._load_program_knowledge("ازاي اعمل بيع")
    assert first == second
    assert "خطوات البيع" in second
