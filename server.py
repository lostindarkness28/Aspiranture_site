import re
import pymysql
from pymysql.cursors import DictCursor
from flask import Flask, request, jsonify, Response

app = Flask(__name__, static_folder="static", static_url_path="")


def get_db():
    return pymysql.connect(
        host="mysql-3fb1cd55-tv42-96c4.h.aivencloud.com",
        port=18044,
        user="avnadmin",
        password="AVNS_1S6LqtDQwlrJALmW4Wi",
        database="defaultdb",
        charset="utf8mb4",
        cursorclass=DictCursor,
        ssl={"ssl_mode": "REQUIRED"},
        autocommit=True
    )


def build_sample_ticket(disciplines) -> list:
    pools = []
    for d in disciplines:
        cleaned = [line.strip() for line in (d["questions"] or "").splitlines() if line.strip()]
        if cleaned:
            pools.append(cleaned)

    ticket = []
    round_idx = 0
    while len(ticket) < 3 and pools:
        added_in_round = False
        for pool in pools:
            if round_idx < len(pool) and len(ticket) < 3:
                ticket.append(pool[round_idx])
                added_in_round = True
        if not added_in_round:
            break
        round_idx += 1

    while len(ticket) < 3:
        ticket.append("Теоретичні та практичні засади інженерії програмного забезпечення (додайте питання у розділи).")
    return ticket


@app.route("/")
def index():
    return app.send_static_file("index.html")


@app.route("/api/login", methods=["POST"])
def api_login():
    data = request.get_json(force=True)
    login = (data.get("login") or "").strip().lower()
    password = (data.get("password") or "").strip()

    if not login or not password:
        return jsonify({"ok": False, "error": "Введіть логін та пароль"}), 400

    if not re.match(r"^[a-zA-Z0-9._-]+@kpi\.ua$", login):
        return jsonify({"ok": False, "error": "Дозволена тільки корпоративна пошта у форматі name@kpi.ua"}), 400

    conn = get_db()
    with conn.cursor() as cur:
        cur.execute(
            "SELECT user_id, login, role, full_name FROM Users WHERE LOWER(login) = %s AND password = %s",
            (login, password)
        )
        user = cur.fetchone()
    conn.close()

    if not user:
        return jsonify({"ok": False, "error": "Невірний логін або пароль"}), 401
    return jsonify({"ok": True, "user": user})


@app.route("/api/state", methods=["GET"])
def api_state():
    conn = get_db()
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM Specialties ORDER BY specialty_id")
        specialties = cur.fetchall()

        cur.execute("""
            SELECT p.*, s.code AS specialty_code, s.name AS specialty_name
            FROM EducationalPrograms p
            JOIN Specialties s ON p.specialty_id = s.specialty_id
            WHERE p.program_id = 1
        """)
        program = cur.fetchone()

        cur.execute("SELECT * FROM Disciplines WHERE program_id = 1 ORDER BY discipline_id")
        disciplines = cur.fetchall()
    conn.close()

    return jsonify({
        "specialties": specialties,
        "program": program,
        "disciplines": disciplines,
        "sample_ticket": build_sample_ticket(disciplines)
    })


@app.route("/api/program", methods=["POST"])
def api_update_program():
    data = request.get_json(force=True)
    conn = get_db()
    with conn.cursor() as cur:
        cur.execute("SELECT status FROM EducationalPrograms WHERE program_id = 1")
        if cur.fetchone()["status"] == "Approved":
            conn.close()
            return jsonify({"ok": False, "error": "Програма затверджена. Редагування заблоковано."}), 403

        cur.execute("""
            UPDATE EducationalPrograms
            SET specialty_id = %s, academic_year = %s, goal = %s, developers = %s, guarantor_name = %s
            WHERE program_id = 1
        """, (
            int(data.get("specialty_id", 1)),
            data.get("academic_year", "2026–2027"),
            data.get("goal", ""),
            data.get("developers", ""),
            data.get("guarantor_name", "")
        ))
    conn.close()
    return jsonify({"ok": True})


@app.route("/api/disciplines", methods=["POST"])
def api_add_discipline():
    data = request.get_json(force=True)
    title = (data.get("title") or "").strip()
    if not title:
        return jsonify({"ok": False, "error": "Заповніть назву розділу"}), 400

    try:
        credits_ects = float(data.get("credits_ects", 0))
    except (ValueError, TypeError):
        return jsonify({"ok": False, "error": "Некоректне значення кредитів"}), 400

    if credits_ects <= 0 or credits_ects > 30:
        return jsonify({"ok": False, "error": "Кількість кредитів має бути від 1 до 30"}), 400

    conn = get_db()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO Disciplines (program_id, title, credits_ects, questions, literature) VALUES (1, %s, %s, %s, %s)",
                (title, credits_ects, data.get("questions", ""), data.get("literature", ""))
            )
    except pymysql.MySQLError as e:
        conn.close()
        return jsonify({"ok": False, "error": e.args[1]}), 400
    conn.close()
    return jsonify({"ok": True})


@app.route("/api/disciplines/<int:disc_id>", methods=["DELETE"])
def api_delete_discipline(disc_id):
    conn = get_db()
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM Disciplines WHERE discipline_id = %s", (disc_id,))
    except pymysql.MySQLError as e:
        conn.close()
        return jsonify({"ok": False, "error": e.args[1]}), 400
    conn.close()
    return jsonify({"ok": True})


@app.route("/api/status", methods=["POST"])
def api_change_status():
    data = request.get_json(force=True)
    if data.get("role") not in ["Гарант", "Завідувач"]:
        return jsonify({"ok": False, "error": "Недостатньо прав"}), 403

    conn = get_db()
    with conn.cursor() as cur:
        if data.get("status") == "Approved":
            cur.execute("SELECT COUNT(*) AS cnt FROM Disciplines WHERE program_id = 1")
            if cur.fetchone()["cnt"] == 0:
                conn.close()
                return jsonify({"ok": False, "error": "Додайте хоча б один розділ"}), 400

        cur.execute("UPDATE EducationalPrograms SET status = %s WHERE program_id = 1", (data.get("status"),))
    conn.close()
    return jsonify({"ok": True})


@app.route("/api/export/word", methods=["GET"])
def api_export_word():
    conn = get_db()
    with conn.cursor() as cur:
        cur.execute("""
            SELECT p.*, s.code AS specialty_code, s.name AS specialty_name
            FROM EducationalPrograms p
            JOIN Specialties s ON p.specialty_id = s.specialty_id
            WHERE p.program_id = 1
        """)
        prog = cur.fetchone()
        cur.execute("SELECT * FROM Disciplines WHERE program_id = 1 ORDER BY discipline_id")
        disciplines = cur.fetchall()
    conn.close()

    if prog["status"] != "Approved":
        return jsonify({"ok": False, "error": "Експорт дозволено тільки для затвердженої програми"}), 400

    sections_html = ""
    all_lit = []
    for idx, d in enumerate(disciplines, 1):
        q_lines = [line.strip() for line in (d["questions"] or "").splitlines() if line.strip()]
        q_html = "".join(f"<p style='margin:2pt 0;'>{q_idx}. {q_text}</p>" for q_idx, q_text in enumerate(q_lines, 1)) or "<p>Питання не вказані.</p>"
        sections_html += f"<h4>2.{idx}. {d['title']}</h4>{q_html}"

        if d["literature"]:
            for l_line in d["literature"].splitlines():
                clean_lit = l_line.strip()
                if clean_lit and clean_lit not in all_lit:
                    all_lit.append(clean_lit)

    lit_html = "".join(f"<p style='margin:2pt 0;'>{l_idx}. {item}</p>" for l_idx, item in enumerate(all_lit, 1)) or "<p>1. Рекомендована фахова література кафедри.</p>"
    sample_questions = build_sample_ticket(disciplines)
    guarantor = prog["guarantor_name"] or "Євгенія СУЛЕМА"

    doc_html = f"""
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word'>
    <head><meta charset='utf-8'><title>Програма вступного випробування</title>
    <style>
        body {{ font-family: 'Times New Roman', serif; font-size: 12pt; line-height: 1.3; }}
        .center {{ text-align: center; }}
        .right {{ text-align: right; }}
        table {{ border-collapse: collapse; width: 100%; margin: 8pt 0; }}
        th, td {{ border: 1px solid black; padding: 6pt 8pt; font-size: 11.5pt; }}
    </style>
    </head>
    <body>
        <p class='center'><b>МІНІСТЕРСТВО ОСВІТИ І НАУКИ УКРАЇНИ<br>НАЦІОНАЛЬНИЙ ТЕХНІЧНИЙ УНІВЕРСИТЕТ УКРАЇНИ<br>«КИЇВСЬКИЙ ПОЛІТЕХНІЧНИЙ ІНСТИТУТ ІМЕНІ ІГОРЯ СІКОРСЬКОГО»</b></p>
        <p class='right'><b>ЗАТВЕРДЖУЮ</b><br>Голова Приймальної комісії,<br>Ректор _____________ Анатолій МЕЛЬНИЧЕНКО<br>«___» ____________ 2026 р.</p>
        <br>
        <h3 class='center'>ПРОГРАМА ВСТУПНОГО ІСПИТУ ЗІ СПЕЦІАЛЬНОСТІ<br>{prog['specialty_code']} «{prog['specialty_name']}»</h3>
        <p class='center'>для вступу на навчання для здобуття ступеня доктора філософії<br>({prog['academic_year']} навчальний рік)</p>
        <hr>
        <h4>1. ЗАГАЛЬНІ ВІДОМОСТІ</h4>
        <p>{prog['goal']}</p>
        <p>Вступне випробування проводиться у письмовій формі. Екзаменаційний білет містить 3 питання з різних тематичних розділів. Тривалість виконання роботи — 90 хвилин.</p>
        <h4>2. ТЕМИ, ЯКІ ВИНОСЯТЬСЯ НА ВСТУПНЕ ВИПРОБУВАННЯ</h4>
        {sections_html}
        <h4>3. НАВЧАЛЬНО-МЕТОДИЧНІ МАТЕРІАЛИ</h4>
        {lit_html}
        <h4>4. РЕЙТИНГОВА СИСТЕМА ОЦІНЮВАННЯ</h4>
        <table>
            <tr><th>Питання білета</th><th>Максимальний бал</th><th>Критерії оцінювання</th></tr>
            <tr><td>Питання 1</td><td>30 балів</td><td>Повна, обґрунтована теоретична відповідь — 27–30 балів</td></tr>
            <tr><td>Питання 2</td><td>30 балів</td><td>Повна відповідь з прикладами застосування — 27–30 балів</td></tr>
            <tr><td>Питання 3</td><td>40 балів</td><td>Комплексне розв'язання прикладної задачі — 36–40 балів</td></tr>
            <tr><td><b>Разом</b></td><td><b>100 балів</b></td><td>Мінімальний прохідний бал — 60 балів (переводиться у шкалу 100–200)</td></tr>
        </table>
        <h4>5. Приклад екзаменаційного білету</h4>
        <table>
            <tr><td>
                <p class='center' style='margin:2pt 0;'>Національний технічний університет України<br>«Київський політехнічний інститут імені Ігоря СІКОРСЬКОГО»<br>Освітній ступінь доктор філософії<br>Спеціальність {prog['specialty_code']} {prog['specialty_name']}</p>
                <p class='center' style='margin:6pt 0;'><b>ЕКЗАМЕНАЦІЙНИЙ БІЛЕТ № ____</b></p>
                <p style='margin:4pt 0;'>1. {sample_questions[0]}</p>
                <p style='margin:4pt 0;'>2. {sample_questions[1]}</p>
                <p style='margin:4pt 0;'>3. {sample_questions[2]}</p>
                <p style='margin:8pt 0 2pt 0;'>Затверджено:<br>Гарант освітньої програми _____________ {guarantor}</p>
            </td></tr>
        </table>
        <br>
        <p><b>Розробники програми:</b> {prog['developers'] or '—'}</p>
        <p><b>Гарант освітньої програми:</b> {guarantor}</p>
    </body>
    </html>
    """
    return Response(
        doc_html,
        mimetype="application/msword",
        headers={"Content-Disposition": f"attachment; filename=Programa_Vstupu_{prog['specialty_code']}_2026.doc"}
    )


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)