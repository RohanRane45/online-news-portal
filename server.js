const express = require('express');
const mysql = require('mysql2');
const bodyParser = require('body-parser');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// --- 1. SETUP UPLOADS FOLDERS ---
const uploadDir = './uploads';
const profileDir = './uploads/profiles';

if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir);
}
if (!fs.existsSync(profileDir)) {
    fs.mkdirSync(profileDir, { recursive: true });
}

app.use('/uploads', express.static('uploads'));

// --- 2. CONFIGURE STORAGE ---
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        if (file.fieldname === "profilePhoto") {
            cb(null, 'uploads/profiles/');
        } else {
            cb(null, 'uploads/');
        }
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

// --- 3. CONNECTION TO MYSQL ---
const db = mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: 'root',
    database: 'news_portal'
});

db.connect((err) => {
    if (err) {
        console.error('Error connecting to MySQL:', err);
        return;
    }
    console.log('Connected to the MySQL Database!');
});

// --- 4. AUTH ROUTES (Login/Register) ---

app.post('/register', (req, res) => {
    const { fullname, email, password, security_answer, role } = req.body;
    const sql = "INSERT INTO users (fullname, email, password, security_answer, role) VALUES (?, ?, ?, ?, ?)";
    db.query(sql, [fullname, email, password, security_answer, role || 'user'], (err, result) => {
        if (err) return res.status(500).send("Error registering user");
        res.send("User Registered Successfully!");
    });
});

app.post('/login', (req, res) => {
    const { email, password } = req.body;
    const sql = "SELECT * FROM users WHERE email = ? AND password = ?";
    db.query(sql, [email, password], (err, results) => {
        if (err) return res.status(500).json({ success: false, message: "Server error" });
        if (results.length > 0) {
            res.json({ success: true, message: "Login successful", user: results[0] });
        } else {
            res.status(401).json({ success: false, message: "Invalid email or password" });
        }
    });
});

// --- 5. NEWS ROUTES ---

app.post('/add-news', upload.single('image'), (req, res) => {
    const { title, category, content, author } = req.body;
    const imageUrl = req.file ? `/uploads/${req.file.filename}` : '';

    // UPDATED: author is now correctly passed into the values
    const sql = "INSERT INTO news (title, category, content, author, image_url) VALUES (?, ?, ?, ?, ?)";
    db.query(sql, [title, category, content, author || 'Admin', imageUrl], (err, result) => {
        if (err) {
            console.error("Insert Error:", err);
            return res.status(500).send("Error saving news article");
        }
        res.send("News article published successfully!");
    });
});

app.get('/get-news', (req, res) => {
    const sortOrder = req.query.sort === 'oldest' ? 'ASC' : 'DESC';
    const sql = `SELECT * FROM news ORDER BY created_at ${sortOrder}`;
    db.query(sql, (err, results) => {
        if (err) return res.status(500).send(err);
        res.json(results);
    });
});

app.get('/get-news-by-category/:category', (req, res) => {
    const category = req.params.category;
    const sql = "SELECT * FROM news WHERE category = ? ORDER BY created_at DESC";
    db.query(sql, [category], (err, results) => {
        if (err) return res.status(500).send("Error fetching category news");
        res.json(results);
    });
});

app.post('/delete-news', (req, res) => {
    const { id } = req.body;
    const sql = "DELETE FROM news WHERE id = ?";
    db.query(sql, [id], (err, result) => {
        if (err) return res.status(500).send("Error deleting news");
        res.send("News article deleted successfully!");
    });
});

app.get('/get-single-news/:id', (req, res) => {
    const sql = "SELECT * FROM news WHERE id = ?";
    db.query(sql, [req.params.id], (err, results) => {
        if (err) return res.status(500).send(err);
        res.json(results[0]);
    });
});

app.post('/update-news', upload.single('image'), (req, res) => {
    const { id, title, category, content } = req.body;

    if (req.file) {
        const imageUrl = `/uploads/${req.file.filename}`;
        const sql = "UPDATE news SET title = ?, category = ?, content = ?, image_url = ? WHERE id = ?";
        db.query(sql, [title, category, content, imageUrl, id], (err, result) => {
            if (err) return res.status(500).send("Update error with image");
            res.send("News article updated successfully with new image!");
        });
    } else {
        const sql = "UPDATE news SET title = ?, category = ?, content = ? WHERE id = ?";
        db.query(sql, [title, category, content, id], (err, result) => {
            if (err) return res.status(500).send("Update error (text only)");
            res.send("News article updated successfully!");
        });
    }
});

app.get('/get-categories', (req, res) => {
    const sql = "SELECT DISTINCT category FROM news";
    db.query(sql, (err, results) => {
        if (err) return res.status(500).send(err);
        res.json(results.map(row => row.category));
    });
});

// --- 6. USER PROFILE & SECURITY ---

app.post('/get-profile', (req, res) => {
    const sql = "SELECT fullname, email, profile_photo, role, created_at FROM users WHERE email = ?";
    db.query(sql, [req.body.email], (err, results) => {
        if (err || results.length === 0) return res.status(404).send("User not found");
        res.json(results[0]);
    });
});

app.post('/update-full-profile', upload.single('profilePhoto'), (req, res) => {
    const { oldEmail, newName, newEmail } = req.body;
    let photoPath = req.file ? `/uploads/profiles/${req.file.filename}` : null;

    let sql, params;
    if (photoPath) {
        sql = "UPDATE users SET fullname = ?, email = ?, profile_photo = ? WHERE email = ?";
        params = [newName, newEmail, photoPath, oldEmail];
    } else {
        sql = "UPDATE users SET fullname = ?, email = ? WHERE email = ?";
        params = [newName, newEmail, oldEmail];
    }

    db.query(sql, params, (err, result) => {
        if (err) {
            console.error("DATABASE ERROR:", err);
            return res.status(500).json({ success: false, message: "Error updating database" });
        }
        res.json({ success: true, message: "Profile updated successfully!" });
    });
});

app.post('/verify-security', (req, res) => {
    const { email, answer } = req.body;
    const sql = "SELECT * FROM users WHERE email = ? AND security_answer = ?";
    db.query(sql, [email, answer], (err, results) => {
        if (results.length > 0) res.json({ success: true });
        else res.json({ success: false, message: "Incorrect answer!" });
    });
});

app.post('/reset-password', (req, res) => {
    const sql = "UPDATE users SET password = ? WHERE email = ?";
    db.query(sql, [req.body.newPassword, req.body.email], (err, result) => {
        if (err) return res.status(500).send(err);
        res.send("Password updated!");
    });
});

// --- 7. COMMENTS SECTION ---

app.post('/add-comment', (req, res) => {
    const { news_id, user_name, comment_text } = req.body;
    const sql = "INSERT INTO comments (news_id, user_name, comment_text) VALUES (?, ?, ?)";
    db.query(sql, [news_id, user_name, comment_text], (err, result) => {
        if (err) return res.status(500).send(err);
        res.send("Comment added!");
    });
});

app.get('/get-comments/:news_id', (req, res) => {
    const sql = "SELECT * FROM comments WHERE news_id = ? ORDER BY created_at DESC";
    db.query(sql, [req.params.news_id], (err, results) => {
        if (err) return res.status(500).send(err);
        res.json(results);
    });
});

app.get('/user-comments/:username', (req, res) => {
    const sql = "SELECT * FROM comments WHERE user_name = ? ORDER BY created_at DESC";
    db.query(sql, [req.params.username], (err, results) => {
        if (err) return res.status(500).send(err);
        res.json(results);
    });
});

app.post('/delete-comment', (req, res) => {
    const { id } = req.body;
    const sql = "DELETE FROM comments WHERE id = ?";
    db.query(sql, [id], (err, result) => {
        if (err) return res.status(500).send("Error deleting comment");
        res.send("Comment deleted!");
    });
});

// --- 8. MASTER ADMIN ROUTES ---

app.get('/get-all-users', (req, res) => {
    const sql = "SELECT id, fullname, email, role FROM users";
    db.query(sql, (err, results) => {
        if (err) return res.status(500).send(err);
        res.json(results);
    });
});

app.post('/delete-user', (req, res) => {
    const { email } = req.body;
    const sql = "DELETE FROM users WHERE email = ?";
    db.query(sql, [email], (err, result) => {
        if (err) return res.status(500).send("Error deleting user");
        res.send("User removed successfully!");
    });
});

// --- 9. START SERVER ---
app.listen(3000, () => {
    console.log('Server is running on http://localhost:3000');
});