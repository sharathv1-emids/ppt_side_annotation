#!/bin/bash

# Document Annotation POC - Quick Start Script
# This script helps you set up and run the entire application

set -e

echo "=========================================="
echo "Document Annotation & Evidence Search POC"
echo "=========================================="
echo ""

# Check Node.js installation
echo "✓ Checking Node.js installation..."
if ! command -v node &> /dev/null; then
    echo "✗ Node.js not found. Please install Node.js 20 LTS"
    exit 1
fi

NODE_VERSION=$(node -v)
echo "  Found: $NODE_VERSION"
echo ""

# Setup Backend
echo "Setting up Backend..."
echo "  Installing dependencies..."
cd backend
npm install > /dev/null 2>&1

# Check if .env exists, create if not
if [ ! -f .env ]; then
    echo "  Creating .env from .env.example..."
    cp .env.example .env
fi

cd ..
echo "  ✓ Backend ready"
echo ""

# Setup Frontend
echo "Setting up Frontend..."
echo "  Installing dependencies..."
cd frontend
npm install > /dev/null 2>&1

# Check if .env exists, create if not
if [ ! -f .env ]; then
    echo "  Creating .env from .env.example..."
    cp .env.example .env
fi

cd ..
echo "  ✓ Frontend ready"
echo ""

echo "=========================================="
echo "SETUP COMPLETE!"
echo "=========================================="
echo ""
echo "To start the application, open two terminals:"
echo ""
echo "Terminal 1 (Backend):"
echo "  cd backend"
echo "  npm run dev"
echo "  → Backend will run on http://localhost:3000"
echo ""
echo "Terminal 2 (Frontend):"
echo "  cd frontend"
echo "  npm run dev"
echo "  → Frontend will run on http://localhost:5173"
echo ""
echo "Then:"
echo "  1. Open http://localhost:5173 in your browser"
echo "  2. Upload a DOCX, PPTX, or PDF document"
echo "  3. Highlight text and search for supporting evidence"
echo "  4. View annotations with confidence scores"
echo ""
echo "API Documentation: See README.md"
echo "Architecture: See ARCHITECTURE.md"
echo ""
