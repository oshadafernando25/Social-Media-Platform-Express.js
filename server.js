// server.js
// Complete Social Media Platform with Express.js + MongoDB

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const fs = require('fs');

// Import models
const User = require('./models/User');
const Post = require('./models/Post');

const app = express();
const PORT = process.env.PORT || 3000;

// ----------------------------------------------------------------------
// Middleware
// ----------------------------------------------------------------------
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ----------------------------------------------------------------------
// MongoDB Connection
// ----------------------------------------------------------------------
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('✅ Connected to MongoDB'))
  .catch(err => console.error('❌ MongoDB connection error:', err));

// ----------------------------------------------------------------------
// Multer Configuration (Image Upload)
// ----------------------------------------------------------------------
const uploadDir = './public/uploads';
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'public/uploads/'),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, unique + '-' + file.originalname);
  }
});

const fileFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'image/jpg', 'image/gif'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed'), false);
  }
};

const upload = multer({ 
  storage, 
  fileFilter, 
  limits: { fileSize: 5 * 1024 * 1024 } 
});

// ----------------------------------------------------------------------
// ✅ FIXED: Authentication Middleware
// ----------------------------------------------------------------------
const authenticateToken = (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'Access denied. No token provided.' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
      if (err) {
        if (err.name === 'TokenExpiredError') {
          return res.status(403).json({ error: 'Token has expired. Please login again.' });
        }
        return res.status(403).json({ error: 'Invalid token.' });
      }
      
      // Attach user to request object
      req.user = user;
      next(); // ✅ Make sure next() is called here
    });
  } catch (error) {
    console.error('Authentication error:', error);
    return res.status(500).json({ error: 'Authentication failed' });
  }
};

// ----------------------------------------------------------------------
// Authentication Routes
// ----------------------------------------------------------------------

// POST /api/auth/signup
app.post('/api/auth/signup', async (req, res) => {
  const { username, email, password } = req.body;

  if (!username || !email || !password) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  try {
    console.log('Signup attempt:', { username, email });

    const existingUser = await User.findOne({ $or: [{ email }, { username }] });
    if (existingUser) {
      return res.status(409).json({ error: 'User already exists' });
    }

    const newUser = new User({ username, email, password });
    await newUser.save();
    
    console.log('User saved successfully');

    const { password: _, ...userWithoutPassword } = newUser.toObject();
    res.status(201).json(userWithoutPassword);
  } catch (error) {
    console.error('Signup error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/auth/login
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  try {
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const isValid = await user.comparePassword(password);
    if (!isValid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { userId: user._id, email: user.email, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: 'Login successful',
      token,
      user: { id: user._id, username: user.username, email: user.email }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/profile (protected)
app.get('/api/profile', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('-password');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ----------------------------------------------------------------------
// ✅ FIXED: Post CRUD Routes
// ----------------------------------------------------------------------

// CREATE a post (protected)
app.post('/api/posts', authenticateToken, async (req, res) => {
  const { title, content, imageUrl } = req.body;

  if (!title || !content) {
    return res.status(400).json({ error: 'Title and content are required' });
  }

  try {
    console.log('Creating post for user:', req.user.username);
    
    const newPost = new Post({
      title,
      content,
      author: req.user.username,
      authorId: req.user.userId,
      imageUrl: imageUrl || null
    });
    
    await newPost.save();
    console.log('Post created successfully');
    res.status(201).json(newPost);
  } catch (error) {
    console.error('Post creation error:', error);
    res.status(500).json({ error: error.message });
  }
});

// READ all posts (public) with pagination
app.get('/api/posts', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const skip = (page - 1) * limit;

  try {
    const totalPosts = await Post.countDocuments();
    const posts = await Post.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('authorId', 'username email');

    res.json({
      posts,
      pagination: {
        currentPage: page,
        limit,
        totalPosts,
        totalPages: Math.ceil(totalPosts / limit),
        hasNextPage: page < Math.ceil(totalPosts / limit),
        hasPrevPage: page > 1
      }
    });
  } catch (error) {
    console.error('Get posts error:', error);
    res.status(500).json({ error: error.message });
  }
});

// READ a single post
app.get('/api/posts/:id', async (req, res) => {
  try {
    const post = await Post.findById(req.params.id).populate('authorId', 'username email');
    if (!post) return res.status(404).json({ error: 'Post not found' });
    res.json(post);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// UPDATE a post (protected)
app.put('/api/posts/:id', authenticateToken, async (req, res) => {
  const { title, content } = req.body;

  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });

    if (post.authorId.toString() !== req.user.userId) {
      return res.status(403).json({ error: 'You can only edit your own posts' });
    }

    if (title) post.title = title;
    if (content) post.content = content;
    await post.save();

    res.json(post);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE a post (protected)
app.delete('/api/posts/:id', authenticateToken, async (req, res) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });

    if (post.authorId.toString() !== req.user.userId) {
      return res.status(403).json({ error: 'You can only delete your own posts' });
    }

    await post.deleteOne();
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ----------------------------------------------------------------------
// Image Upload (Protected)
// ----------------------------------------------------------------------
app.post('/api/upload', authenticateToken, upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  res.json({
    message: 'Upload successful',
    imageUrl: `/uploads/${req.file.filename}`
  });
});

// ----------------------------------------------------------------------
// Error handler for multer
// ----------------------------------------------------------------------
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File too large. Maximum size is 5MB' });
    }
    return res.status(400).json({ error: error.message });
  }
  next(error);
});

// ----------------------------------------------------------------------
// EJS Pages (Frontend)
// ----------------------------------------------------------------------

app.get('/posts', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 5;
  const skip = (page - 1) * limit;

  try {
    const totalPosts = await Post.countDocuments();
    const posts = await Post.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const totalPages = Math.ceil(totalPosts / limit);

    res.render('posts', {
      posts,
      pagination: {
        currentPage: page,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
        nextPage: page + 1,
        prevPage: page - 1
      },
      title: 'All Posts'
    });
  } catch (error) {
    res.status(500).send('Server Error');
  }
});

app.get('/posts/new', (req, res) => {
  res.render('new-post', { error: null });
});

app.post('/posts', upload.single('image'), async (req, res) => {
  const { title, content, author } = req.body;

  if (!title || !content || !author) {
    return res.render('new-post', { error: 'All fields are required' });
  }

  try {
    const user = await User.findOne({ username: author });
    if (!user) {
      return res.render('new-post', { error: 'Author not found. Please sign up first.' });
    }

    const newPost = new Post({
      title,
      content,
      author: user.username,
      authorId: user._id,
      imageUrl: req.file ? `/uploads/${req.file.filename}` : null
    });
    await newPost.save();
    res.redirect('/posts');
  } catch (error) {
    res.render('new-post', { error: error.message });
  }
});

// ----------------------------------------------------------------------
// Start Server
// ----------------------------------------------------------------------
app.listen(PORT, () => {
  console.log(`\n🚀 Server running on http://localhost:${PORT}`);
  console.log('\n📝 API Endpoints:');
  console.log('   POST   /api/auth/signup');
  console.log('   POST   /api/auth/login');
  console.log('   GET    /api/profile (protected)');
  console.log('   POST   /api/posts (protected)');
  console.log('   GET    /api/posts');
  console.log('   GET    /api/posts/:id');
  console.log('   PUT    /api/posts/:id (protected)');
  console.log('   DELETE /api/posts/:id (protected)');
  console.log('   POST   /api/upload (protected)\n');
});