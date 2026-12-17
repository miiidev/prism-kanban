use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::models::{
    BoardData, Column, ExtractionDraft, Folder, FolderNode, ScheduledSession, Task,
    TimetableRecord, TopicProgress, UpcomingDeadline, WorkspaceSnapshot,
};

fn ensure_column(conn: &Connection, table: &str, column: &str, alter_sql: &str) -> Result<(), String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| e.to_string())?;
    let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
    let mut exists = false;
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let name: String = row.get(1).map_err(|e| e.to_string())?;
        if name == column {
            exists = true;
            break;
        }
    }
    if !exists {
        conn.execute(alter_sql, [])
            .map_err(|e| format!("Migration failed on {table}.{column}: {e}"))?;
    }
    Ok(())
}

pub fn init_db(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS folders (
            id TEXT PRIMARY KEY,
            parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            kind TEXT NOT NULL CHECK (kind IN ('course', 'topic', 'assignment')),
            due_date TEXT,
            summary TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT,
            rev INTEGER NOT NULL DEFAULT 1,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS columns (
            id TEXT PRIMARY KEY,
            folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT,
            rev INTEGER NOT NULL DEFAULT 1,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
            column_id TEXT NOT NULL REFERENCES columns(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High')),
            due_date TEXT,
            notes TEXT,
            source_timestamp TEXT,
            source_file TEXT,
            source_quote TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            estimated_minutes INTEGER NOT NULL DEFAULT 45,
            updated_at TEXT,
            rev INTEGER NOT NULL DEFAULT 1,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS timetable_config (
            id TEXT PRIMARY KEY,
            data_json TEXT NOT NULL,
            rev INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS scheduled_sessions (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            date TEXT NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'missed')),
            updated_at TEXT NOT NULL,
            rev INTEGER NOT NULL DEFAULT 1
        );
        ",
    )
    .map_err(|e| format!("Failed to initialize database schema: {e}"))?;

    // Idempotent migrations for existing v1 databases
    ensure_column(conn, "folders", "updated_at", "ALTER TABLE folders ADD COLUMN updated_at TEXT")?;
    ensure_column(conn, "folders", "rev", "ALTER TABLE folders ADD COLUMN rev INTEGER NOT NULL DEFAULT 1")?;
    ensure_column(conn, "folders", "deleted_at", "ALTER TABLE folders ADD COLUMN deleted_at TEXT")?;

    ensure_column(conn, "columns", "updated_at", "ALTER TABLE columns ADD COLUMN updated_at TEXT")?;
    ensure_column(conn, "columns", "rev", "ALTER TABLE columns ADD COLUMN rev INTEGER NOT NULL DEFAULT 1")?;
    ensure_column(conn, "columns", "deleted_at", "ALTER TABLE columns ADD COLUMN deleted_at TEXT")?;

    ensure_column(conn, "tasks", "estimated_minutes", "ALTER TABLE tasks ADD COLUMN estimated_minutes INTEGER NOT NULL DEFAULT 45")?;
    ensure_column(conn, "tasks", "updated_at", "ALTER TABLE tasks ADD COLUMN updated_at TEXT")?;
    ensure_column(conn, "tasks", "rev", "ALTER TABLE tasks ADD COLUMN rev INTEGER NOT NULL DEFAULT 1")?;
    ensure_column(conn, "tasks", "deleted_at", "ALTER TABLE tasks ADD COLUMN deleted_at TEXT")?;

    Ok(())
}

pub fn seed_sample_data(conn: &Connection) -> Result<(), String> {
    let tt_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM timetable_config", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if tt_count == 0 {
        let now = Utc::now().to_rfc3339();
        let default_tt = serde_json::json!({
            "version": 1,
            "skipped": false,
            "studyWindow": { "start": "08:00", "end": "22:00" },
            "maxHoursPerDay": 4,
            "breakMinutes": 15,
            "preferredTime": "evening",
            "skipMalaysianHolidays": true,
            "classes": [
                { "id": "cls_1", "name": "CS201 Data Structures", "day": 0, "start": "09:00", "end": "11:00", "venue": "DK2", "color": "teal" },
                { "id": "cls_2", "name": "OS301 Operating Systems", "day": 1, "start": "10:00", "end": "12:00", "venue": "Lecture Hall A", "color": "ocean" },
                { "id": "cls_3", "name": "CN210 Computer Networks", "day": 2, "start": "14:00", "end": "16:00", "venue": "Lab 3", "color": "plum" },
                { "id": "cls_4", "name": "MA204 Linear Algebra", "day": 4, "start": "09:00", "end": "11:00", "venue": "Tutorial Room 2", "color": "emerald" }
            ],
            "daysOff": [],
            "busy": [],
            "cancelledClasses": []
        });
        conn.execute(
            "INSERT INTO timetable_config (id, data_json, rev, updated_at) VALUES ('default', ?1, 1, ?2)",
            params![default_tt.to_string(), now],
        )
        .map_err(|e| e.to_string())?;
    }

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM folders", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if count > 0 {
        return Ok(());
    }

    let now = Utc::now().to_rfc3339();

    let c_ds = create_folder(conn, None, "Data Structures".into(), "course".into(), None, None)?;
    let c_os = create_folder(conn, None, "Operating Systems".into(), "course".into(), None, None)?;
    let c_cn = create_folder(conn, None, "Computer Networks".into(), "course".into(), None, None)?;
    let c_la = create_folder(conn, None, "Linear Algebra".into(), "course".into(), None, None)?;

    // Data Structures Topics
    let t_trees = create_folder(conn, Some(c_ds.id.clone()), "Trees".into(), "topic".into(), None, None)?;
    let t_graphs = create_folder(conn, Some(c_ds.id.clone()), "Graphs".into(), "topic".into(), None, None)?;
    let t_heaps = create_folder(conn, Some(c_ds.id.clone()), "Heaps".into(), "topic".into(), None, None)?;

    // Lab 2: Binary Search Trees
    let a_lab2 = create_folder(
        conn,
        Some(t_trees.id.clone()),
        "Lab 2: Binary Search Trees".into(),
        "assignment".into(),
        Some("2026-12-22".into()),
        Some("Implement balanced BST insertion, deletion, and traversal with unit tests.".into()),
    )?;

    let lab2_cols = get_columns_for_folder(conn, &a_lab2.id)?;
    let todo_id = &lab2_cols[0].id;
    let doing_id = &lab2_cols[1].id;
    let done_id = &lab2_cols[2].id;

    insert_seed_task(
        conn,
        &a_lab2.id,
        todo_id,
        "Implement insert, search, and delete methods",
        "High",
        Some("2026-12-20"),
        Some("Must handle duplicate keys per rubric section 2. Avoid recursive stack overflow on unbalanced inputs."),
        Some("48:30"),
        Some("CS201_Lecture_09_Trees.m4a"),
        Some("Make sure Lab 2 handles duplicate keys properly and passes empty-tree edge cases before Tuesday."),
        0,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_lab2.id,
        todo_id,
        "Handle duplicate keys per rubric section 2",
        "High",
        Some("2026-12-20"),
        Some("Store frequency count or route duplicates consistently."),
        Some("50:12"),
        Some("CS201_Lecture_09_Trees.m4a"),
        Some("Duplicate keys should increment the node counter rather than inserting a second node."),
        1,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_lab2.id,
        todo_id,
        "Write unit tests for empty trees & edge cases",
        "Medium",
        Some("2026-12-21"),
        Some("Minimum 90% branch coverage required."),
        None,
        None,
        None,
        2,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_lab2.id,
        todo_id,
        "Measure time complexity on 10k skewed nodes",
        "Low",
        Some("2026-12-22"),
        None,
        None,
        None,
        None,
        3,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_lab2.id,
        doing_id,
        "Implement in-order & level-order traversals",
        "Medium",
        Some("2026-12-19"),
        Some("Return Vec<i32> without mutating tree state."),
        None,
        None,
        None,
        0,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_lab2.id,
        doing_id,
        "Set up CMake + GoogleTest scaffold",
        "Low",
        Some("2026-12-18"),
        None,
        None,
        None,
        None,
        1,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_lab2.id,
        done_id,
        "Read starter header files & node struct",
        "Low",
        None,
        None,
        None,
        None,
        None,
        0,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_lab2.id,
        done_id,
        "Clone course repository and verify build",
        "Low",
        None,
        None,
        None,
        None,
        None,
        1,
        &now,
    )?;

    // Quiz 3: Red-Black Trees
    let a_quiz3 = create_folder(
        conn,
        Some(t_trees.id.clone()),
        "Quiz 3: Red-Black Trees".into(),
        "assignment".into(),
        Some("2026-12-19".into()),
        Some("In-class quiz covering rotation and recoloring cases.".into()),
    )?;
    let q3_cols = get_columns_for_folder(conn, &a_quiz3.id)?;
    insert_seed_task(
        conn,
        &a_quiz3.id,
        &q3_cols[0].id,
        "Review red-black tree rotation & recoloring cases",
        "High",
        Some("2026-12-18"),
        Some("Focus on uncle-red vs uncle-black cases."),
        Some("05:10"),
        Some("CS201_Lecture_09_Trees.m4a"),
        Some("Quiz 3 will test both left-right rotations and recoloring on Friday."),
        0,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_quiz3.id,
        &q3_cols[0].id,
        "Complete practice worksheet problems 1-6",
        "Medium",
        Some("2026-12-19"),
        None,
        Some("06:40"),
        Some("CS201_Lecture_09_Trees.m4a"),
        None,
        1,
        &now,
    )?;

    // Graphs -> HW 4
    let a_hw4 = create_folder(
        conn,
        Some(t_graphs.id.clone()),
        "HW 4: Shortest Paths".into(),
        "assignment".into(),
        Some("2026-12-26".into()),
        Some("Implement Dijkstra and BFS cycle detection.".into()),
    )?;
    let hw4_cols = get_columns_for_folder(conn, &a_hw4.id)?;
    insert_seed_task(
        conn,
        &a_hw4.id,
        &hw4_cols[0].id,
        "Implement Dijkstra shortest-path priority queue",
        "Medium",
        Some("2026-12-21"),
        None,
        None,
        None,
        None,
        0,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_hw4.id,
        &hw4_cols[1].id,
        "Build adjacency list & BFS cycle detector",
        "Medium",
        Some("2026-12-20"),
        None,
        None,
        None,
        None,
        0,
        &now,
    )?;

    // Heaps -> Lab 1 (all done)
    let a_heaps = create_folder(
        conn,
        Some(t_heaps.id.clone()),
        "Lab 1: Binary Heaps".into(),
        "assignment".into(),
        Some("2026-12-15".into()),
        Some("Min-heap implementation with O(n) heapify.".into()),
    )?;
    let heap_cols = get_columns_for_folder(conn, &a_heaps.id)?;
    insert_seed_task(
        conn,
        &a_heaps.id,
        &heap_cols[2].id,
        "Implement binary min-heap percolateUp/Down",
        "Low",
        Some("2026-12-14"),
        None,
        None,
        None,
        None,
        0,
        &now,
    )?;
    insert_seed_task(
        conn,
        &a_heaps.id,
        &heap_cols[2].id,
        "Verify heapify O(n) benchmark test suite",
        "Low",
        Some("2026-12-15"),
        None,
        None,
        None,
        None,
        1,
        &now,
    )?;

    // Operating Systems
    let t_sched = create_folder(conn, Some(c_os.id), "Scheduling".into(), "topic".into(), None, None)?;
    let a_sched = create_folder(
        conn,
        Some(t_sched.id),
        "Process Scheduler Sim".into(),
        "assignment".into(),
        Some("2026-12-24".into()),
        Some("Compare FIFO, SJF, and MLFQ turnaround latency.".into()),
    )?;
    let sched_cols = get_columns_for_folder(conn, &a_sched.id)?;
    insert_seed_task(conn, &a_sched.id, &sched_cols[0].id, "Implement MLFQ priority boost timer", "High", Some("2026-12-23"), None, None, None, None, 0, &now)?;
    insert_seed_task(conn, &a_sched.id, &sched_cols[2].id, "Parse workload trace CSV files", "Low", Some("2026-12-20"), None, None, None, None, 0, &now)?;

    // Computer Networks
    let t_tcp = create_folder(conn, Some(c_cn.id), "Transport Layer".into(), "topic".into(), None, None)?;
    let a_tcp = create_folder(
        conn,
        Some(t_tcp.id),
        "TCP Congestion Lab".into(),
        "assignment".into(),
        Some("2026-12-27".into()),
        Some("Analyze AIMD cwnd traces in Wireshark.".into()),
    )?;
    let tcp_cols = get_columns_for_folder(conn, &a_tcp.id)?;
    insert_seed_task(conn, &a_tcp.id, &tcp_cols[0].id, "Plot cwnd vs RTT from capture trace", "Medium", Some("2026-12-26"), None, None, None, None, 0, &now)?;
    insert_seed_task(conn, &a_tcp.id, &tcp_cols[2].id, "Capture 3-way handshake packet dump", "Low", Some("2026-12-22"), None, None, None, None, 0, &now)?;

    // Linear Algebra
    let t_eig = create_folder(conn, Some(c_la.id), "Eigenvalues".into(), "topic".into(), None, None)?;
    let a_eig = create_folder(
        conn,
        Some(t_eig.id),
        "Problem Set 5: Diagonalization".into(),
        "assignment".into(),
        Some("2026-12-16".into()),
        None,
    )?;
    let eig_cols = get_columns_for_folder(conn, &a_eig.id)?;
    insert_seed_task(conn, &a_eig.id, &eig_cols[2].id, "Submit scanned PDF of proofs 1-5", "Low", Some("2026-12-16"), None, None, None, None, 0, &now)?;

    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn insert_seed_task(
    conn: &Connection,
    folder_id: &str,
    column_id: &str,
    title: &str,
    priority: &str,
    due_date: Option<&str>,
    notes: Option<&str>,
    source_timestamp: Option<&str>,
    source_file: Option<&str>,
    source_quote: Option<&str>,
    sort_order: i64,
    created_at: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO tasks (id, folder_id, column_id, title, priority, due_date, notes, source_timestamp, source_file, source_quote, sort_order, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            Uuid::new_v4().to_string(),
            folder_id,
            column_id,
            title,
            priority,
            due_date,
            notes,
            source_timestamp,
            source_file,
            source_quote,
            sort_order,
            created_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn get_all_folders(conn: &Connection) -> Result<Vec<Folder>, String> {
    let mut stmt = conn
        .prepare("SELECT id, parent_id, name, kind, due_date, summary, sort_order, created_at, updated_at, rev FROM folders WHERE deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Folder {
                id: row.get(0)?,
                parent_id: row.get(1)?,
                name: row.get(2)?,
                kind: row.get(3)?,
                due_date: row.get(4)?,
                summary: row.get(5)?,
                sort_order: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                rev: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

fn get_task_counts_by_folder(conn: &Connection) -> Result<HashMap<String, (i64, i64)>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT t.folder_id,
                    COUNT(*) as total,
                    COALESCE(SUM(CASE WHEN LOWER(c.name) = 'done' THEN 1 ELSE 0 END), 0) as done
             FROM tasks t
             JOIN columns c ON t.column_id = c.id
             WHERE t.deleted_at IS NULL AND c.deleted_at IS NULL
             GROUP BY t.folder_id",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?, row.get::<_, i64>(2)?)))
        .map_err(|e| e.to_string())?;

    let mut map = HashMap::new();
    for r in rows {
        let (fid, total, done) = r.map_err(|e| e.to_string())?;
        map.insert(fid, (total, done));
    }
    Ok(map)
}

fn build_node(
    folder: &Folder,
    children_map: &HashMap<Option<String>, Vec<Folder>>,
    counts: &HashMap<String, (i64, i64)>,
) -> FolderNode {
    let child_folders = children_map.get(&Some(folder.id.clone())).cloned().unwrap_or_default();
    let mut children = Vec::with_capacity(child_folders.len());
    for cf in &child_folders {
        children.push(build_node(cf, children_map, counts));
    }

    let (mut total_tasks, mut done_tasks) = counts.get(&folder.id).copied().unwrap_or((0, 0));
    let mut active_assignments = if folder.kind == "assignment" {
        if total_tasks == 0 || done_tasks < total_tasks { 1 } else { 0 }
    } else {
        0
    };
    let mut next_due = if folder.kind == "assignment" && (total_tasks == 0 || done_tasks < total_tasks) {
        folder.due_date.clone()
    } else {
        None
    };

    for ch in &children {
        total_tasks += ch.total_tasks;
        done_tasks += ch.done_tasks;
        active_assignments += ch.active_assignments;
        if let Some(cd) = &ch.next_due_date {
            next_due = match next_due {
                None => Some(cd.clone()),
                Some(ref cur) if cd < cur => Some(cd.clone()),
                other => other,
            };
        }
    }

    FolderNode {
        id: folder.id.clone(),
        parent_id: folder.parent_id.clone(),
        name: folder.name.clone(),
        kind: folder.kind.clone(),
        due_date: folder.due_date.clone(),
        summary: folder.summary.clone(),
        sort_order: folder.sort_order,
        created_at: folder.created_at.clone(),
        updated_at: folder.updated_at.clone(),
        rev: folder.rev,
        total_tasks,
        done_tasks,
        active_assignments,
        next_due_date: next_due,
        children,
    }
}

pub fn get_folder_tree(conn: &Connection) -> Result<Vec<FolderNode>, String> {
    let folders = get_all_folders(conn)?;
    let counts = get_task_counts_by_folder(conn)?;
    let mut children_map: HashMap<Option<String>, Vec<Folder>> = HashMap::new();
    for f in folders {
        children_map.entry(f.parent_id.clone()).or_default().push(f);
    }

    let roots = children_map.get(&None).cloned().unwrap_or_default();
    Ok(roots
        .iter()
        .map(|r| build_node(r, &children_map, &counts))
        .collect())
}

pub fn get_upcoming_deadlines(conn: &Connection) -> Result<Vec<UpcomingDeadline>, String> {
    let folders = get_all_folders(conn)?;
    let counts = get_task_counts_by_folder(conn)?;
    let folder_map: HashMap<String, Folder> = folders.iter().map(|f| (f.id.clone(), f.clone())).collect();

    let mut list = Vec::new();
    for f in folders {
        if f.kind != "assignment" {
            continue;
        }
        let Some(due) = f.due_date.clone() else {
            continue;
        };
        let (total, done) = counts.get(&f.id).copied().unwrap_or((0, 0));
        if total > 0 && done >= total {
            continue;
        }
        // Walk up to find course name
        let mut course_name = String::from("Course");
        let mut cur_parent = f.parent_id.clone();
        while let Some(pid) = cur_parent {
            if let Some(pf) = folder_map.get(&pid) {
                if pf.kind == "course" {
                    course_name = pf.name.clone();
                    break;
                }
                cur_parent = pf.parent_id.clone();
            } else {
                break;
            }
        }
        list.push(UpcomingDeadline {
            folder_id: f.id,
            title: f.name,
            course_name,
            due_date: due,
            total_tasks: total,
            done_tasks: done,
        });
    }

    list.sort_by(|a, b| a.due_date.cmp(&b.due_date));
    list.truncate(6);
    Ok(list)
}

pub fn create_folder(
    conn: &Connection,
    parent_id: Option<String>,
    name: String,
    kind: String,
    due_date: Option<String>,
    summary: Option<String>,
) -> Result<Folder, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Folder name cannot be empty".into());
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let max_order: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order), -1) FROM folders WHERE parent_id IS ?1",
            params![parent_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let sort_order = max_order + 1;

    conn.execute(
        "INSERT INTO folders (id, parent_id, name, kind, due_date, summary, sort_order, created_at, updated_at, rev)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, 1)",
        params![id, parent_id, trimmed, kind, due_date, summary, sort_order, now],
    )
    .map_err(|e| format!("Failed to create folder: {e}"))?;

    if kind == "assignment" {
        for (idx, col_name) in ["To Do", "Doing", "Done"].iter().enumerate() {
            conn.execute(
                "INSERT INTO columns (id, folder_id, name, sort_order, updated_at, rev) VALUES (?1, ?2, ?3, ?4, ?5, 1)",
                params![Uuid::new_v4().to_string(), id, col_name, idx as i64, now],
            )
            .map_err(|e| format!("Failed to seed default columns: {e}"))?;
        }
    }

    Ok(Folder {
        id,
        parent_id,
        name: trimmed,
        kind,
        due_date,
        summary,
        sort_order,
        created_at: now.clone(),
        updated_at: Some(now),
        rev: 1,
    })
}

pub fn update_folder(
    conn: &Connection,
    id: &str,
    name: Option<String>,
    parent_id: Option<Option<String>>,
    due_date: Option<Option<String>>,
    summary: Option<Option<String>>,
    sort_order: Option<i64>,
) -> Result<Folder, String> {
    let existing = get_folder_by_id(conn, id)?;
    let new_name = name.map(|s| s.trim().to_string()).unwrap_or(existing.name);
    let new_parent = parent_id.unwrap_or(existing.parent_id);
    let new_due = due_date.unwrap_or(existing.due_date);
    let new_summary = summary.unwrap_or(existing.summary);
    let new_order = sort_order.unwrap_or(existing.sort_order);
    let now = Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE folders SET name = ?1, parent_id = ?2, due_date = ?3, summary = ?4, sort_order = ?5, updated_at = ?6, rev = rev + 1 WHERE id = ?7",
        params![new_name, new_parent, new_due, new_summary, new_order, now, id],
    )
    .map_err(|e| e.to_string())?;

    get_folder_by_id(conn, id)
}

pub fn delete_folder(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM folders WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn get_folder_by_id(conn: &Connection, id: &str) -> Result<Folder, String> {
    conn.query_row(
        "SELECT id, parent_id, name, kind, due_date, summary, sort_order, created_at, updated_at, rev FROM folders WHERE id = ?1 AND deleted_at IS NULL",
        params![id],
        |row| {
            Ok(Folder {
                id: row.get(0)?,
                parent_id: row.get(1)?,
                name: row.get(2)?,
                kind: row.get(3)?,
                due_date: row.get(4)?,
                summary: row.get(5)?,
                sort_order: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                rev: row.get(9)?,
            })
        },
    )
    .map_err(|e| format!("Folder not found: {e}"))
}

fn get_columns_for_folder(conn: &Connection, folder_id: &str) -> Result<Vec<Column>, String> {
    let mut stmt = conn
        .prepare("SELECT id, folder_id, name, sort_order, updated_at, rev FROM columns WHERE folder_id = ?1 AND deleted_at IS NULL ORDER BY sort_order ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![folder_id], |row| {
            Ok(Column {
                id: row.get(0)?,
                folder_id: row.get(1)?,
                name: row.get(2)?,
                sort_order: row.get(3)?,
                updated_at: row.get(4)?,
                rev: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut cols = Vec::new();
    for r in rows {
        cols.push(r.map_err(|e| e.to_string())?);
    }
    Ok(cols)
}

pub fn get_board_data(conn: &Connection, folder_id: &str, rollup: bool) -> Result<BoardData, String> {
    let folder = get_folder_by_id(conn, folder_id)?;

    if !rollup && folder.kind == "assignment" {
        let columns = get_columns_for_folder(conn, folder_id)?;
        let mut stmt = conn
            .prepare(
                "SELECT t.id, t.folder_id, t.column_id, t.title, t.priority, t.due_date, t.notes,
                        t.source_timestamp, t.source_file, t.source_quote, t.sort_order, t.created_at,
                        t.estimated_minutes, t.updated_at, t.rev, c.name
                 FROM tasks t
                 JOIN columns c ON t.column_id = c.id
                 WHERE t.folder_id = ?1 AND t.deleted_at IS NULL
                 ORDER BY c.sort_order ASC, t.sort_order ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![folder_id], |row| {
                Ok(Task {
                    id: row.get(0)?,
                    folder_id: row.get(1)?,
                    column_id: row.get(2)?,
                    title: row.get(3)?,
                    priority: row.get(4)?,
                    due_date: row.get(5)?,
                    notes: row.get(6)?,
                    source_timestamp: row.get(7)?,
                    source_file: row.get(8)?,
                    source_quote: row.get(9)?,
                    sort_order: row.get(10)?,
                    created_at: row.get(11)?,
                    estimated_minutes: row.get(12)?,
                    updated_at: row.get(13)?,
                    rev: row.get(14)?,
                    origin_path: None,
                    column_name: Some(row.get(15)?),
                })
            })
            .map_err(|e| e.to_string())?;

        let mut tasks = Vec::new();
        for r in rows {
            tasks.push(r.map_err(|e| e.to_string())?);
        }

        return Ok(BoardData {
            folder,
            columns,
            tasks,
            is_rollup: false,
            child_topics: vec![],
        });
    }

    // Roll-Up mode across descendant assignments
    let all_folders = get_all_folders(conn)?;
    let folder_map: HashMap<String, Folder> = all_folders.iter().map(|f| (f.id.clone(), f.clone())).collect();
    let mut children_map: HashMap<String, Vec<String>> = HashMap::new();
    for f in &all_folders {
        if let Some(pid) = &f.parent_id {
            children_map.entry(pid.clone()).or_default().push(f.id.clone());
        }
    }

    let mut assignment_ids = Vec::new();
    let mut queue = vec![folder_id.to_string()];
    let mut visited = HashSet::new();
    while let Some(cur) = queue.pop() {
        if !visited.insert(cur.clone()) {
            continue;
        }
        if let Some(cf) = folder_map.get(&cur) {
            if cf.kind == "assignment" {
                assignment_ids.push(cf.id.clone());
            }
        }
        if let Some(ch) = children_map.get(&cur) {
            for cid in ch {
                queue.push(cid.clone());
            }
        }
    }

    let mut child_topics = Vec::new();
    if folder.kind == "course" {
        let counts = get_task_counts_by_folder(conn)?;
        if let Some(topic_ids) = children_map.get(&folder.id) {
            for tid in topic_ids {
                if let Some(tf) = folder_map.get(tid) {
                    let mut total = 0;
                    let mut done = 0;
                    if let Some(aids) = children_map.get(tid) {
                        for aid in aids {
                            let (t, d) = counts.get(aid).copied().unwrap_or((0, 0));
                            total += t;
                            done += d;
                        }
                    }
                    child_topics.push(TopicProgress {
                        id: tf.id.clone(),
                        name: tf.name.clone(),
                        total_tasks: total,
                        done_tasks: done,
                    });
                }
            }
        }
    }

    let mut tasks = Vec::new();
    let mut seen_col_names = vec!["To Do".to_string(), "Doing".to_string(), "Done".to_string()];

    for aid in &assignment_ids {
        let origin_path = build_origin_path(aid, folder_id, &folder_map);
        let mut stmt = conn
            .prepare(
                "SELECT t.id, t.folder_id, t.column_id, t.title, t.priority, t.due_date, t.notes,
                        t.source_timestamp, t.source_file, t.source_quote, t.sort_order, t.created_at,
                        t.estimated_minutes, t.updated_at, t.rev, c.name
                 FROM tasks t
                 JOIN columns c ON t.column_id = c.id
                 WHERE t.folder_id = ?1 AND t.deleted_at IS NULL
                 ORDER BY t.sort_order ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![aid], |row| {
                let col_name: String = row.get(15)?;
                Ok(Task {
                    id: row.get(0)?,
                    folder_id: row.get(1)?,
                    column_id: format!("rollup:{col_name}"),
                    title: row.get(3)?,
                    priority: row.get(4)?,
                    due_date: row.get(5)?,
                    notes: row.get(6)?,
                    source_timestamp: row.get(7)?,
                    source_file: row.get(8)?,
                    source_quote: row.get(9)?,
                    sort_order: row.get(10)?,
                    created_at: row.get(11)?,
                    estimated_minutes: row.get(12)?,
                    updated_at: row.get(13)?,
                    rev: row.get(14)?,
                    origin_path: Some(origin_path.clone()),
                    column_name: Some(col_name),
                })
            })
            .map_err(|e| e.to_string())?;

        for r in rows {
            let t = r.map_err(|e| e.to_string())?;
            if let Some(cn) = &t.column_name {
                if !seen_col_names.iter().any(|x| x.eq_ignore_ascii_case(cn)) {
                    seen_col_names.push(cn.clone());
                }
            }
            tasks.push(t);
        }
    }

    let columns = seen_col_names
        .into_iter()
        .enumerate()
        .map(|(i, name)| Column {
            id: format!("rollup:{name}"),
            folder_id: folder.id.clone(),
            name,
            sort_order: i as i64,
            updated_at: None,
            rev: 1,
        })
        .collect();

    Ok(BoardData {
        folder,
        columns,
        tasks,
        is_rollup: true,
        child_topics,
    })
}

fn build_origin_path(assignment_id: &str, stop_at_id: &str, folder_map: &HashMap<String, Folder>) -> String {
    let mut parts = Vec::new();
    let mut cur = Some(assignment_id.to_string());
    while let Some(id) = cur {
        if id == stop_at_id {
            break;
        }
        if let Some(f) = folder_map.get(&id) {
            parts.push(f.name.clone());
            cur = f.parent_id.clone();
        } else {
            break;
        }
    }
    parts.reverse();
    parts.join(" › ")
}

pub fn create_column(conn: &Connection, folder_id: &str, name: String) -> Result<Column, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Column name cannot be empty".into());
    }
    let id = Uuid::new_v4().to_string();
    let max_order: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order), -1) FROM columns WHERE folder_id = ?1",
            params![folder_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let sort_order = max_order + 1;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO columns (id, folder_id, name, sort_order, updated_at, rev) VALUES (?1, ?2, ?3, ?4, ?5, 1)",
        params![id, folder_id, trimmed, sort_order, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(Column {
        id,
        folder_id: folder_id.to_string(),
        name: trimmed,
        sort_order,
        updated_at: Some(now),
        rev: 1,
    })
}

pub fn update_column(conn: &Connection, id: &str, name: String) -> Result<Column, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Column name cannot be empty".into());
    }
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE columns SET name = ?1, updated_at = ?2, rev = rev + 1 WHERE id = ?3",
        params![trimmed, now, id],
    )
    .map_err(|e| e.to_string())?;
    conn.query_row(
        "SELECT id, folder_id, name, sort_order, updated_at, rev FROM columns WHERE id = ?1",
        params![id],
        |row| {
            Ok(Column {
                id: row.get(0)?,
                folder_id: row.get(1)?,
                name: row.get(2)?,
                sort_order: row.get(3)?,
                updated_at: row.get(4)?,
                rev: row.get(5)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

pub fn delete_column(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM columns WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn create_task(
    conn: &Connection,
    folder_id: &str,
    column_id: &str,
    title: String,
    priority: Option<String>,
    due_date: Option<String>,
    notes: Option<String>,
    estimated_minutes: Option<i64>,
) -> Result<Task, String> {
    let trimmed = title.trim().to_string();
    if trimmed.is_empty() {
        return Err("Task title cannot be empty".into());
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let prio = priority.unwrap_or_else(|| "Medium".into());
    let est = estimated_minutes.unwrap_or(45).max(15);
    let max_order: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order), -1) FROM tasks WHERE column_id = ?1",
            params![column_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let sort_order = max_order + 1;

    conn.execute(
        "INSERT INTO tasks (id, folder_id, column_id, title, priority, due_date, notes, sort_order, created_at, estimated_minutes, updated_at, rev)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?9, 1)",
        params![id, folder_id, column_id, trimmed, prio, due_date, notes, sort_order, now, est],
    )
    .map_err(|e| e.to_string())?;

    get_task_by_id(conn, &id)
}

#[allow(clippy::too_many_arguments)]
pub fn update_task(
    conn: &Connection,
    id: &str,
    title: Option<String>,
    priority: Option<String>,
    due_date: Option<Option<String>>,
    notes: Option<Option<String>>,
    column_id: Option<String>,
    estimated_minutes: Option<i64>,
) -> Result<Task, String> {
    let existing = get_task_by_id(conn, id)?;
    let new_title = title.map(|s| s.trim().to_string()).unwrap_or(existing.title);
    let new_prio = priority.unwrap_or(existing.priority);
    let new_due = due_date.unwrap_or(existing.due_date);
    let new_notes = notes.unwrap_or(existing.notes);
    let new_est = estimated_minutes.unwrap_or(existing.estimated_minutes).max(15);
    let new_col = match column_id {
        Some(cid) => resolve_target_column_id(conn, &existing.folder_id, &cid)?,
        None => existing.column_id,
    };
    let now = Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE tasks SET title = ?1, priority = ?2, due_date = ?3, notes = ?4, column_id = ?5, estimated_minutes = ?6, updated_at = ?7, rev = rev + 1 WHERE id = ?8",
        params![new_title, new_prio, new_due, new_notes, new_col, new_est, now, id],
    )
    .map_err(|e| e.to_string())?;

    get_task_by_id(conn, id)
}

fn resolve_target_column_id(conn: &Connection, task_folder_id: &str, target_col_id: &str) -> Result<String, String> {
    if let Some(col_name) = target_col_id.strip_prefix("rollup:") {
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM columns WHERE folder_id = ?1 AND LOWER(name) = LOWER(?2) LIMIT 1",
                params![task_folder_id, col_name],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some(cid) = existing {
            return Ok(cid);
        }
        let created = create_column(conn, task_folder_id, col_name.to_string())?;
        return Ok(created.id);
    }
    Ok(target_col_id.to_string())
}

pub fn move_task(
    conn: &mut Connection,
    task_id: &str,
    target_column_id: &str,
    new_sort_order: i64,
) -> Result<(), String> {
    let task = get_task_by_id(conn, task_id)?;
    let resolved_col_id = resolve_target_column_id(conn, &task.folder_id, target_column_id)?;

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Collect remaining tasks in old column if cross-column move
    if task.column_id != resolved_col_id {
        let mut old_ids: Vec<String> = {
            let mut stmt = tx
                .prepare("SELECT id FROM tasks WHERE column_id = ?1 AND id != ?2 ORDER BY sort_order ASC")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![task.column_id, task_id], |r| r.get(0))
                .map_err(|e| e.to_string())?;
            rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
        };
        for (idx, oid) in old_ids.drain(..).enumerate() {
            tx.execute(
                "UPDATE tasks SET sort_order = ?1 WHERE id = ?2",
                params![idx as i64, oid],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    let mut target_ids: Vec<String> = {
        let mut stmt = tx
            .prepare("SELECT id FROM tasks WHERE column_id = ?1 AND id != ?2 ORDER BY sort_order ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![resolved_col_id, task_id], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    let insert_idx = (new_sort_order.max(0) as usize).min(target_ids.len());
    target_ids.insert(insert_idx, task_id.to_string());

    tx.execute(
        "UPDATE tasks SET column_id = ?1 WHERE id = ?2",
        params![resolved_col_id, task_id],
    )
    .map_err(|e| e.to_string())?;

    for (idx, tid) in target_ids.iter().enumerate() {
        tx.execute(
            "UPDATE tasks SET sort_order = ?1 WHERE id = ?2",
            params![idx as i64, tid],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_task(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM tasks WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn get_task_by_id(conn: &Connection, id: &str) -> Result<Task, String> {
    conn.query_row(
        "SELECT t.id, t.folder_id, t.column_id, t.title, t.priority, t.due_date, t.notes,
                t.source_timestamp, t.source_file, t.source_quote, t.sort_order, t.created_at,
                t.estimated_minutes, t.updated_at, t.rev, c.name
         FROM tasks t
         JOIN columns c ON t.column_id = c.id
         WHERE t.id = ?1 AND t.deleted_at IS NULL",
        params![id],
        |row| {
            Ok(Task {
                id: row.get(0)?,
                folder_id: row.get(1)?,
                column_id: row.get(2)?,
                title: row.get(3)?,
                priority: row.get(4)?,
                due_date: row.get(5)?,
                notes: row.get(6)?,
                source_timestamp: row.get(7)?,
                source_file: row.get(8)?,
                source_quote: row.get(9)?,
                sort_order: row.get(10)?,
                created_at: row.get(11)?,
                estimated_minutes: row.get(12)?,
                updated_at: row.get(13)?,
                rev: row.get(14)?,
                origin_path: None,
                column_name: Some(row.get(15)?),
            })
        },
    )
    .map_err(|e| format!("Task not found: {e}"))
}

pub fn commit_extracted_brief(
    conn: &mut Connection,
    drafts: Vec<ExtractionDraft>,
) -> Result<Vec<String>, String> {
    if drafts.is_empty() {
        return Err("No assignments selected to commit".into());
    }
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    let mut created_assignment_ids = Vec::new();

    for draft in drafts {
        // 1. Resolve or create Course
        let course_id = if let Some(cid) = draft.matched_course_id.filter(|s| !s.is_empty()) {
            cid
        } else {
            let existing: Option<String> = tx
                .query_row(
                    "SELECT id FROM folders WHERE parent_id IS NULL AND kind = 'course' AND LOWER(name) = LOWER(?1) LIMIT 1",
                    params![draft.course_name.trim()],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if let Some(id) = existing {
                id
            } else {
                let id = Uuid::new_v4().to_string();
                let order: i64 = tx
                    .query_row(
                        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM folders WHERE parent_id IS NULL",
                        [],
                        |r| r.get(0),
                    )
                    .map_err(|e| e.to_string())?;
                tx.execute(
                    "INSERT INTO folders (id, parent_id, name, kind, sort_order, created_at) VALUES (?1, NULL, ?2, 'course', ?3, ?4)",
                    params![id, draft.course_name.trim(), order, now],
                )
                .map_err(|e| e.to_string())?;
                id
            }
        };

        // 2. Resolve or create Topic
        let topic_id = if let Some(tid) = draft.matched_topic_id.filter(|s| !s.is_empty()) {
            tid
        } else {
            let existing: Option<String> = tx
                .query_row(
                    "SELECT id FROM folders WHERE parent_id = ?1 AND kind = 'topic' AND LOWER(name) = LOWER(?2) LIMIT 1",
                    params![course_id, draft.topic_name.trim()],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if let Some(id) = existing {
                id
            } else {
                let id = Uuid::new_v4().to_string();
                let order: i64 = tx
                    .query_row(
                        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM folders WHERE parent_id = ?1",
                        params![course_id],
                        |r| r.get(0),
                    )
                    .map_err(|e| e.to_string())?;
                tx.execute(
                    "INSERT INTO folders (id, parent_id, name, kind, sort_order, created_at) VALUES (?1, ?2, ?3, 'topic', ?4, ?5)",
                    params![id, course_id, draft.topic_name.trim(), order, now],
                )
                .map_err(|e| e.to_string())?;
                id
            }
        };

        // 3. Create Assignment + default columns
        let assign_id = Uuid::new_v4().to_string();
        let assign_order: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM folders WHERE parent_id = ?1",
                params![topic_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO folders (id, parent_id, name, kind, due_date, summary, sort_order, created_at)
             VALUES (?1, ?2, ?3, 'assignment', ?4, ?5, ?6, ?7)",
            params![
                assign_id,
                topic_id,
                draft.assignment.title.trim(),
                draft.assignment.due_date,
                draft.assignment.summary,
                assign_order,
                now
            ],
        )
        .map_err(|e| e.to_string())?;

        let mut col_map: HashMap<String, String> = HashMap::new();
        for (idx, cname) in ["To Do", "Doing", "Done"].iter().enumerate() {
            let cid = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO columns (id, folder_id, name, sort_order) VALUES (?1, ?2, ?3, ?4)",
                params![cid, assign_id, cname, idx as i64],
            )
            .map_err(|e| e.to_string())?;
            col_map.insert(cname.to_lowercase(), cid);
        }

        // 4. Insert tasks
        let default_col_id = col_map.get("to do").unwrap().clone();
        for (idx, t) in draft.tasks.iter().enumerate() {
            let target_col = col_map
                .get(&t.status.to_lowercase())
                .cloned()
                .unwrap_or_else(|| default_col_id.clone());
            let prio = match t.priority.as_str() {
                "Low" | "Medium" | "High" => t.priority.as_str(),
                _ => "Medium",
            };
            tx.execute(
                "INSERT INTO tasks (id, folder_id, column_id, title, priority, due_date, notes, source_timestamp, source_file, source_quote, sort_order, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    Uuid::new_v4().to_string(),
                    assign_id,
                    target_col,
                    t.title.trim(),
                    prio,
                    t.due_date,
                    t.notes,
                    t.source_timestamp,
                    draft.source_file,
                    t.source_quote,
                    idx as i64,
                    now
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        created_assignment_ids.push(assign_id);
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(created_assignment_ids)
}

pub fn get_all_tasks_for_scheduling(conn: &Connection) -> Result<Vec<Task>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT t.id, t.folder_id, t.column_id, t.title, t.priority, t.due_date, t.notes,
                    t.source_timestamp, t.source_file, t.source_quote, t.sort_order, t.created_at,
                    t.estimated_minutes, t.updated_at, t.rev, c.name
             FROM tasks t
             JOIN columns c ON t.column_id = c.id
             WHERE t.deleted_at IS NULL AND c.deleted_at IS NULL
             ORDER BY t.sort_order ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Task {
                id: row.get(0)?,
                folder_id: row.get(1)?,
                column_id: row.get(2)?,
                title: row.get(3)?,
                priority: row.get(4)?,
                due_date: row.get(5)?,
                notes: row.get(6)?,
                source_timestamp: row.get(7)?,
                source_file: row.get(8)?,
                source_quote: row.get(9)?,
                sort_order: row.get(10)?,
                created_at: row.get(11)?,
                estimated_minutes: row.get(12)?,
                updated_at: row.get(13)?,
                rev: row.get(14)?,
                origin_path: None,
                column_name: Some(row.get(15)?),
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn get_timetable(conn: &Connection) -> Result<Option<TimetableRecord>, String> {
    conn.query_row(
        "SELECT id, data_json, rev, updated_at FROM timetable_config WHERE id = 'default'",
        [],
        |row| {
            Ok(TimetableRecord {
                id: row.get(0)?,
                data_json: row.get(1)?,
                rev: row.get(2)?,
                updated_at: row.get(3)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn save_timetable(conn: &Connection, data_json: String) -> Result<TimetableRecord, String> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO timetable_config (id, data_json, rev, updated_at)
         VALUES ('default', ?1, 1, ?2)
         ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, rev = timetable_config.rev + 1, updated_at = excluded.updated_at",
        params![data_json, now],
    )
    .map_err(|e| e.to_string())?;
    get_timetable(conn)?.ok_or_else(|| "Failed to reload timetable".into())
}

pub fn get_scheduled_sessions(conn: &Connection) -> Result<Vec<ScheduledSession>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, task_id, date, start_time, end_time, status, updated_at, rev
             FROM scheduled_sessions
             ORDER BY date ASC, start_time ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(ScheduledSession {
                id: row.get(0)?,
                task_id: row.get(1)?,
                date: row.get(2)?,
                start_time: row.get(3)?,
                end_time: row.get(4)?,
                status: row.get(5)?,
                updated_at: row.get(6)?,
                rev: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn replace_scheduled_sessions(
    conn: &mut Connection,
    sessions: Vec<ScheduledSession>,
) -> Result<Vec<ScheduledSession>, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM scheduled_sessions", [])
        .map_err(|e| e.to_string())?;
    for s in &sessions {
        let status = match s.status.as_str() {
            "planned" | "done" | "missed" => s.status.as_str(),
            _ => "planned",
        };
        tx.execute(
            "INSERT INTO scheduled_sessions (id, task_id, date, start_time, end_time, status, updated_at, rev)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![s.id, s.task_id, s.date, s.start_time, s.end_time, status, s.updated_at, s.rev],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    get_scheduled_sessions(conn)
}

pub fn update_session_status(conn: &Connection, id: &str, status: &str) -> Result<(), String> {
    let valid = match status {
        "planned" | "done" | "missed" => status,
        _ => return Err(format!("Invalid session status: {status}")),
    };
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE scheduled_sessions SET status = ?1, updated_at = ?2, rev = rev + 1 WHERE id = ?3",
        params![valid, now, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn export_workspace_json(conn: &Connection) -> Result<WorkspaceSnapshot, String> {
    let folders = get_all_folders(conn)?;
    let mut col_stmt = conn
        .prepare("SELECT id, folder_id, name, sort_order, updated_at, rev FROM columns WHERE deleted_at IS NULL ORDER BY sort_order ASC")
        .map_err(|e| e.to_string())?;
    let col_rows = col_stmt
        .query_map([], |row| {
            Ok(Column {
                id: row.get(0)?,
                folder_id: row.get(1)?,
                name: row.get(2)?,
                sort_order: row.get(3)?,
                updated_at: row.get(4)?,
                rev: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut columns = Vec::new();
    for r in col_rows {
        columns.push(r.map_err(|e| e.to_string())?);
    }

    let tasks = get_all_tasks_for_scheduling(conn)?;
    let timetable = get_timetable(conn)?;
    let sessions = get_scheduled_sessions(conn)?;

    Ok(WorkspaceSnapshot {
        folders,
        columns,
        tasks,
        timetable,
        sessions,
        exported_at: Utc::now().to_rfc3339(),
    })
}

pub fn import_workspace_json(
    conn: &mut Connection,
    snapshot: WorkspaceSnapshot,
) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Sort folders so parents are inserted before children (course -> topic -> assignment)
    let mut folders = snapshot.folders;
    folders.sort_by_key(|f| match f.kind.as_str() {
        "course" => 0,
        "topic" => 1,
        _ => 2,
    });

    for f in folders {
        let existing: Option<(i64, Option<String>)> = tx
            .query_row(
                "SELECT rev, updated_at FROM folders WHERE id = ?1",
                params![f.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let should_write = match existing {
            None => true,
            Some((cur_rev, cur_upd)) => {
                f.rev > cur_rev
                    || (f.rev == cur_rev
                        && f.updated_at.as_deref().unwrap_or("") > cur_upd.as_deref().unwrap_or(""))
            }
        };
        if should_write {
            tx.execute(
                "INSERT INTO folders (id, parent_id, name, kind, due_date, summary, sort_order, created_at, updated_at, rev, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL)
                 ON CONFLICT(id) DO UPDATE SET
                   parent_id = excluded.parent_id,
                   name = excluded.name,
                   kind = excluded.kind,
                   due_date = excluded.due_date,
                   summary = excluded.summary,
                   sort_order = excluded.sort_order,
                   updated_at = excluded.updated_at,
                   rev = excluded.rev,
                   deleted_at = NULL",
                params![
                    f.id,
                    f.parent_id,
                    f.name,
                    f.kind,
                    f.due_date,
                    f.summary,
                    f.sort_order,
                    f.created_at,
                    f.updated_at,
                    f.rev
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    for c in snapshot.columns {
        let existing: Option<(i64, Option<String>)> = tx
            .query_row(
                "SELECT rev, updated_at FROM columns WHERE id = ?1",
                params![c.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let should_write = match existing {
            None => true,
            Some((cur_rev, cur_upd)) => {
                c.rev > cur_rev
                    || (c.rev == cur_rev
                        && c.updated_at.as_deref().unwrap_or("") > cur_upd.as_deref().unwrap_or(""))
            }
        };
        if should_write {
            tx.execute(
                "INSERT INTO columns (id, folder_id, name, sort_order, updated_at, rev, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL)
                 ON CONFLICT(id) DO UPDATE SET
                   folder_id = excluded.folder_id,
                   name = excluded.name,
                   sort_order = excluded.sort_order,
                   updated_at = excluded.updated_at,
                   rev = excluded.rev,
                   deleted_at = NULL",
                params![c.id, c.folder_id, c.name, c.sort_order, c.updated_at, c.rev],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    for t in snapshot.tasks {
        let existing: Option<(i64, Option<String>)> = tx
            .query_row(
                "SELECT rev, updated_at FROM tasks WHERE id = ?1",
                params![t.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let should_write = match existing {
            None => true,
            Some((cur_rev, cur_upd)) => {
                t.rev > cur_rev
                    || (t.rev == cur_rev
                        && t.updated_at.as_deref().unwrap_or("") > cur_upd.as_deref().unwrap_or(""))
            }
        };
        if should_write {
            let prio = match t.priority.as_str() {
                "Low" | "Medium" | "High" => t.priority.as_str(),
                _ => "Medium",
            };
            tx.execute(
                "INSERT INTO tasks (id, folder_id, column_id, title, priority, due_date, notes, source_timestamp, source_file, source_quote, sort_order, created_at, estimated_minutes, updated_at, rev, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, NULL)
                 ON CONFLICT(id) DO UPDATE SET
                   folder_id = excluded.folder_id,
                   column_id = excluded.column_id,
                   title = excluded.title,
                   priority = excluded.priority,
                   due_date = excluded.due_date,
                   notes = excluded.notes,
                   source_timestamp = excluded.source_timestamp,
                   source_file = excluded.source_file,
                   source_quote = excluded.source_quote,
                   sort_order = excluded.sort_order,
                   estimated_minutes = excluded.estimated_minutes,
                   updated_at = excluded.updated_at,
                   rev = excluded.rev,
                   deleted_at = NULL",
                params![
                    t.id,
                    t.folder_id,
                    t.column_id,
                    t.title,
                    prio,
                    t.due_date,
                    t.notes,
                    t.source_timestamp,
                    t.source_file,
                    t.source_quote,
                    t.sort_order,
                    t.created_at,
                    t.estimated_minutes.max(15),
                    t.updated_at,
                    t.rev
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(tt) = snapshot.timetable {
        let existing: Option<(i64, String)> = tx
            .query_row(
                "SELECT rev, updated_at FROM timetable_config WHERE id = ?1",
                params![tt.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let should_write = match existing {
            None => true,
            Some((cur_rev, cur_upd)) => {
                tt.rev > cur_rev || (tt.rev == cur_rev && tt.updated_at > cur_upd)
            }
        };
        if should_write {
            tx.execute(
                "INSERT INTO timetable_config (id, data_json, rev, updated_at)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(id) DO UPDATE SET
                   data_json = excluded.data_json,
                   rev = excluded.rev,
                   updated_at = excluded.updated_at",
                params![tt.id, tt.data_json, tt.rev, tt.updated_at],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    for s in snapshot.sessions {
        let status = match s.status.as_str() {
            "planned" | "done" | "missed" => s.status.as_str(),
            _ => "planned",
        };
        tx.execute(
            "INSERT INTO scheduled_sessions (id, task_id, date, start_time, end_time, status, updated_at, rev)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
               task_id = excluded.task_id,
               date = excluded.date,
               start_time = excluded.start_time,
               end_time = excluded.end_time,
               status = excluded.status,
               updated_at = excluded.updated_at,
               rev = excluded.rev",
            params![s.id, s.task_id, s.date, s.start_time, s.end_time, status, s.updated_at, s.rev],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ExtractedAssignmentInfo, ExtractedTaskDraft};

    #[test]
    fn test_seed_and_folder_tree_counts() {
        let conn = Connection::open_in_memory().unwrap();
        init_db(&conn).unwrap();
        seed_sample_data(&conn).unwrap();

        let tree = get_folder_tree(&conn).unwrap();
        assert_eq!(tree.len(), 4);
        assert_eq!(tree[0].name, "Data Structures");
        assert_eq!(tree[0].total_tasks, 14);
        assert_eq!(tree[0].done_tasks, 4);
    }

    #[test]
    fn test_move_task_cross_column_and_rollup() {
        let mut conn = Connection::open_in_memory().unwrap();
        init_db(&conn).unwrap();
        let c = create_folder(&conn, None, "CS101".into(), "course".into(), None, None).unwrap();
        let t = create_folder(&conn, Some(c.id.clone()), "Basics".into(), "topic".into(), None, None).unwrap();
        let a = create_folder(&conn, Some(t.id), "Lab 1".into(), "assignment".into(), None, None).unwrap();

        let board = get_board_data(&conn, &a.id, false).unwrap();
        assert_eq!(board.columns.len(), 3);
        let todo_id = &board.columns[0].id;
        let done_id = &board.columns[2].id;

        let task = create_task(&conn, &a.id, todo_id, "Task A".into(), Some("High".into()), None, None, Some(60)).unwrap();
        assert_eq!(task.estimated_minutes, 60);
        move_task(&mut conn, &task.id, done_id, 0).unwrap();
        let updated = get_board_data(&conn, &a.id, false).unwrap();
        assert_eq!(updated.tasks[0].column_id, *done_id);

        // Rollup move back to To Do
        move_task(&mut conn, &task.id, "rollup:To Do", 0).unwrap();
        let after_rollup = get_board_data(&conn, &c.id, true).unwrap();
        assert_eq!(after_rollup.tasks[0].column_name.as_deref(), Some("To Do"));
    }

    #[test]
    fn test_commit_extracted_brief_transaction() {
        let mut conn = Connection::open_in_memory().unwrap();
        init_db(&conn).unwrap();

        let drafts = vec![ExtractionDraft {
            course_name: "Algorithms".into(),
            topic_name: "Dynamic Programming".into(),
            matched_course_id: None,
            matched_topic_id: None,
            source_file: Some("Lec05.m4a".into()),
            assignment: ExtractedAssignmentInfo {
                title: "Lab 3: Knapsack".into(),
                due_date: Some("2026-12-30".into()),
                summary: Some("Bottom-up DP table".into()),
            },
            tasks: vec![ExtractedTaskDraft {
                title: "Implement 0/1 knapsack".into(),
                priority: "High".into(),
                status: "To Do".into(),
                due_date: Some("2026-12-28".into()),
                source_timestamp: Some("14:22".into()),
                source_quote: Some("Use 1D space optimization".into()),
                notes: None,
            }],
        }];

        let ids = commit_extracted_brief(&mut conn, drafts).unwrap();
        assert_eq!(ids.len(), 1);
        let board = get_board_data(&conn, &ids[0], false).unwrap();
        assert_eq!(board.tasks.len(), 1);
        assert_eq!(board.tasks[0].source_timestamp.as_deref(), Some("14:22"));
    }

    #[test]
    fn test_timetable_sessions_and_snapshot_roundtrip() {
        let mut conn = Connection::open_in_memory().unwrap();
        init_db(&conn).unwrap();
        // Calling init_db twice must be idempotent
        init_db(&conn).unwrap();
        seed_sample_data(&conn).unwrap();

        let tt = get_timetable(&conn).unwrap().expect("seeded timetable");
        assert!(tt.data_json.contains("studyWindow"));

        let saved_tt = save_timetable(&conn, r#"{"studyStart":"09:00","studyEnd":"21:00"}"#.into()).unwrap();
        assert_eq!(saved_tt.rev, 2);

        let all_tasks = get_all_tasks_for_scheduling(&conn).unwrap();
        assert!(!all_tasks.is_empty());

        let sess = ScheduledSession {
            id: "s1".into(),
            task_id: all_tasks[0].id.clone(),
            date: "2026-12-20".into(),
            start_time: "19:00".into(),
            end_time: "20:00".into(),
            status: "planned".into(),
            updated_at: "2026-12-17T00:00:00Z".into(),
            rev: 1,
        };
        let replaced = replace_scheduled_sessions(&mut conn, vec![sess]).unwrap();
        assert_eq!(replaced.len(), 1);

        update_session_status(&conn, "s1", "done").unwrap();
        let after_done = get_scheduled_sessions(&conn).unwrap();
        assert_eq!(after_done[0].status, "done");

        let snap = export_workspace_json(&conn).unwrap();
        let mut conn2 = Connection::open_in_memory().unwrap();
        init_db(&conn2).unwrap();
        import_workspace_json(&mut conn2, snap).unwrap();
        let snap2 = export_workspace_json(&mut conn2).unwrap();
        assert_eq!(snap2.tasks.len(), all_tasks.len());
        assert_eq!(snap2.sessions.len(), 1);
        assert_eq!(snap2.sessions[0].status, "done");
    }
}
