# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a comprehensive Node.js tool for downloading krpano panoramic tiles and automatically processing them into complete face images and spherical panoramas. The project features auto-detection capabilities, smart downloading with concurrent processing, and optional Sharp-based image processing for tile combining and spherical conversion.

## Installation & Setup

```bash
# Install Sharp for image processing (optional but recommended)
npm install sharp

# Basic usage without image processing works with just Node.js built-ins
```

## Key Scripts

The project uses npm scripts defined in package.json:

- `npm start` - Run the downloader (same as `node krpano-downloader.js`)
- `npm run download` - Run with download command
- `npm run validate` - Run with validate command

## Command Line Options

- `--organize` or `-o` - Organize files into level/face folder structure
- `--combine` - Download and combine tiles into complete face images (requires Sharp)
- `--spherical` - Download and create spherical panorama from cubemap faces (requires Sharp)
- `--help` or `-h` - Show help information

## Architecture

### Core Components

**SimpleKrpanoDownloader Class** (`krpano-downloader.js:6`)
- Main downloader class that handles the entire download process
- Manages concurrent downloads with configurable concurrency (default: 8)
- Auto-detects available pyramid levels and grid sizes
- Supports both flat and organized folder structures

### Key Methods

**Level Detection** (`krpano-downloader.js:32`)
- `detectLevels()` - Automatically discovers available pyramid levels by testing URLs
- Tests levels 1-10 by checking if test tiles exist

**Grid Size Detection** (`krpano-downloader.js:89`)
- `detectGridSize()` - Determines tile grid dimensions for each level
- Tests grid sizes from 1x1 up to 20x20

**URL Generation** (`krpano-downloader.js:121`)
- `generateUrls()` - Creates complete download list with organized metadata
- Generates URLs following krpano naming convention: `l{level}_{face}_{row}_{col}.jpg`

**File Organization** (`krpano-downloader.js:263`)
- `organizeFiles()` - Post-download organization into level/face folder structure
- Creates hierarchical directory structure: `level_{X}/face_{Y}/`

**Image Processing** (Sharp Integration)
- `combineFaceImages()` - Merges individual tiles into complete face images using Sharp
- `createSphericalPanorama()` - Converts 6 cubemap faces into equirectangular panorama format
- Pixel-perfect tile stitching without seams
- Progressive JPEG output with 95% quality

### Download Process

1. Auto-detect available levels by testing existence of test tiles
2. For each level, detect grid size by testing tile availability
3. Generate complete URL list for all faces (b, d, f, l, r, u) in alphabetical order
4. Download with configurable concurrency and progress tracking
5. Optionally organize files into structured folders
6. **Optional Image Processing**:
   - Combine tiles into complete face images (--combine)
   - Convert cubemap to spherical panorama (--spherical)

### File Naming Conventions & Output Structures

**Flat Structure**: `l{level}_{face}_{row}_{col}.jpg`
- Example: `l1_f_01_01.jpg`, `l2_b_03_02.jpg`

**Organized Structure**: `level_{X}/face_{Y}/{row}_{col}.jpg`
- Example: `level_1/face_f/01_01.jpg`, `level_2/face_b/03_02.jpg`

**Combined Processing** (--combine):
```
output/
├── l1_*.jpg        # Individual tiles
├── level_1/
│   ├── b.jpg       # Complete back face image
│   ├── d.jpg       # Complete down face image  
│   ├── f.jpg       # Complete front face image
│   ├── l.jpg       # Complete left face image
│   ├── r.jpg       # Complete right face image
│   └── u.jpg       # Complete up face image
```

**Spherical Output** (--spherical):
```
output/
├── level_1/
│   ├── b.jpg, d.jpg, f.jpg, l.jpg, r.jpg, u.jpg
│   └── spherical_panorama.jpg  # Ready for 360° viewers
```

### Faces Processing Order

The downloader processes cube faces in alphabetical order: **b, d, f, l, r, u** (back, down, front, left, right, up)

## Usage Patterns

**Basic Download**:
```bash
node krpano-downloader.js "https://example.com/tiles" ./output
```

**With Organization**:
```bash
node krpano-downloader.js "https://example.com/tiles" ./output --organize
```

**Download + Combine into Face Images**:
```bash
node krpano-downloader.js "https://example.com/tiles" ./output --combine
```

**Download + Create Spherical Panorama**:
```bash
node krpano-downloader.js "https://example.com/tiles" ./output --spherical
```

## Technical Details

- **Node.js Version**: Requires >= 12.0.0
- **HTTP Client**: Uses native `https`/`http` modules
- **Concurrency**: Default 8 concurrent downloads
- **Timeout**: 30 second timeout per download, 10 second timeout for URL checks
- **Headers**: Includes browser-like headers for compatibility
- **Error Handling**: Graceful failure handling with retry capability
- **Image Processing**: Sharp library for high-quality tile combining and spherical conversion
- **Output Quality**: Progressive JPEG with 95% quality for processed images

## URL Pattern Recognition

- **Base URL**: `https://domain.com/path/tiles`
- **Pattern**: `{base}/{face}/l{level}/{row}/l{level}_{face}_{row}_{col}.jpg`
- **Example**: `https://domain.com/tiles/f/l1/01/l1_f_01_01.jpg`

## Face Mapping

- **b** = Back, **d** = Down, **f** = Front
- **l** = Left, **r** = Right, **u** = Up

## Dependencies

**Required**: Native Node.js modules (`fs`, `path`, `https`, `http`)
**Optional**: Sharp library for image processing features (`npm install sharp`)

- Basic downloading functionality works with just Node.js built-ins
- Image processing features (--combine, --spherical) require Sharp library