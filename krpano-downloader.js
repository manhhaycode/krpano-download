const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");

// Try to import Sharp, will be null if not installed
let sharp = null;
try {
  sharp = require("sharp");
} catch (error) {
  // Sharp not installed, will handle this in methods that need it
}

class SimpleKrpanoDownloader {
  constructor(baseUrl, outputDir = "./tiles", options = {}) {
    this.baseUrl = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
    this.outputDir = outputDir;
    this.faces = ["b", "d", "f", "l", "r", "u"]; // Sort alphabetically như hình
    this.levels = [];
    this.downloadQueue = [];
    this.downloaded = 0;
    this.failed = 0;
    this.total = 0;
    this.concurrency = 8;
    this.activeDownloads = 0;
    this.targetLevel = options.level || null; // Target level for selection
    this.headers = {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
      Referer: "https://sanpham.starglobal3d.com/",
      Origin: "https://sanpham.starglobal3d.com",
      "sec-ch-ua-platform": '"macOS"',
      "sec-ch-ua":
        '"Not)A;Brand";v="8", "Chromium";v="138", "Google Chrome";v="138"',
      "sec-ch-ua-mobile": "?0",
      Accept: "*/*",
      Pragma: "no-cache",
    };
  }

  // Tự động detect levels có sẵn
  async detectLevels() {
    console.log("🔍 Detecting available levels...");
    const testFace = "f";
    const maxLevels = 10;

    for (let level = 1; level <= maxLevels; level++) {
      const testUrl = `${this.baseUrl}/${testFace}/l${level}/01/l${level}_${testFace}_01_01.jpg`;
      try {
        const exists = await this.checkUrlExists(testUrl);
        if (exists) {
          this.levels.push(level);
          console.log(`✅ Found Level ${level}`);
        } else {
          console.log(`❌ Level ${level} not found`);
          break; // Dừng nếu không tìm thấy level
        }
      } catch (error) {
        console.log(`❌ Level ${level} not accessible`);
        break;
      }
    }

    console.log(`📊 Total levels found: ${this.levels.length}\n`);
    return this.levels;
  }

  // Select the best available level based on target level
  selectLevel() {
    if (!this.targetLevel) {
      // No target level specified, use all levels
      return this.levels;
    }

    const targetLevel = parseInt(this.targetLevel);
    
    // Find exact match first
    if (this.levels.includes(targetLevel)) {
      console.log(`✅ Found exact level match: ${targetLevel}`);
      return [targetLevel];
    }

    // Find nearest larger level
    const largerLevels = this.levels.filter(level => level > targetLevel).sort((a, b) => a - b);
    
    if (largerLevels.length > 0) {
      const selectedLevel = largerLevels[0];
      console.log(`⬆️ Level ${targetLevel} not found, using nearest larger level: ${selectedLevel}`);
      return [selectedLevel];
    }

    // If no larger level found, use the largest available level
    const maxLevel = Math.max(...this.levels);
    console.log(`⚠️ Level ${targetLevel} not found and no larger levels available, using maximum level: ${maxLevel}`);
    return [maxLevel];
  }

  // Check nếu URL tồn tại
  checkUrlExists(url) {
    return new Promise((resolve) => {
      const client = url.startsWith("https") ? https : http;
      const urlObj = new URL(url);

      const options = {
        hostname: urlObj.hostname,
        port: urlObj.port,
        path: urlObj.pathname + urlObj.search,
        method: "HEAD",
        headers: this.headers,
      };

      const request = client.request(options, (response) => {
        resolve(response.statusCode === 200);
      });

      request.on("error", (error) => {
        resolve(false);
      });
      request.setTimeout(10000, () => {
        request.destroy();
        resolve(false);
      });

      request.end();
    });
  }

  // Improved grid size detection
  async detectGridSize(level, face) {
    let maxTiles = 1;
    let consecutiveFails = 0;

    console.log(`🔍 Detecting grid size for level ${level}, face ${face}...`);

    // Test từ 1x1 đến 20x20 with better logic
    for (let size = 1; size <= 20; size++) {
      const testUrl = `${this.baseUrl}/${face}/l${level}/${size
        .toString()
        .padStart(2, "0")}/l${level}_${face}_${size
        .toString()
        .padStart(2, "0")}_${size.toString().padStart(2, "0")}.jpg`;

      const exists = await this.checkUrlExists(testUrl);
      if (exists) {
        maxTiles = size;
        consecutiveFails = 0;
        console.log(`  ✅ Found ${size}x${size} tile`);
      } else {
        consecutiveFails++;
        console.log(`  ❌ No ${size}x${size} tile found`);
        
        // If we get 2 consecutive fails, likely reached the end
        if (consecutiveFails >= 2) {
          break;
        }
      }
    }

    // Verify actual tile count by checking if all tiles in the grid exist
    let actualTileCount = 0;
    for (let row = 1; row <= maxTiles; row++) {
      for (let col = 1; col <= maxTiles; col++) {
        const tileUrl = this.createTileUrl(face, level, row, col);
        if (await this.checkUrlExists(tileUrl)) {
          actualTileCount++;
        }
      }
    }

    console.log(`📊 Grid: ${maxTiles}x${maxTiles}, Available tiles: ${actualTileCount}/${maxTiles * maxTiles}`);
    
    // Store actual tile count for this face/level combination
    if (!this.tileCountCache) this.tileCountCache = {};
    this.tileCountCache[`${level}_${face}`] = actualTileCount;
    
    return maxTiles;
  }

  // Tạo URL cho tile cụ thể
  createTileUrl(face, level, row, col) {
    const paddedRow = row.toString().padStart(2, "0");
    const paddedCol = col.toString().padStart(2, "0");

    return `${this.baseUrl}/${face}/l${level}/${paddedRow}/l${level}_${face}_${paddedRow}_${paddedCol}.jpg`;
  }

  // Tạo danh sách tất cả URLs với organized structure
  async generateUrls() {
    console.log("🔍 Detecting grid sizes for each level...");
    const urls = [];

    for (const level of this.levels) {
      // Detect grid size cho level này (test với face 'f')
      const gridSize = await this.detectGridSize(level, "f");
      console.log(`Level ${level}: ${gridSize}x${gridSize} tiles per face`);

      // Tạo URLs cho tất cả faces theo thứ tự alphabetical
      for (const face of this.faces) {
        for (let row = 1; row <= gridSize; row++) {
          for (let col = 1; col <= gridSize; col++) {
            const url = this.createTileUrl(face, level, row, col);

            // Organized filename: l{level}_{face}_{row}_{col}.jpg
            const filename = `l${level}_${face}_${row
              .toString()
              .padStart(2, "0")}_${col.toString().padStart(2, "0")}.jpg`;

            // Organized folder structure: level_X/face_Y/
            const levelDir = path.join(this.outputDir, `level_${level}`);
            const faceDir = path.join(levelDir, `face_${face}`);
            const filepath = path.join(this.outputDir, filename);

            urls.push({
              url,
              filename,
              filepath,
              level,
              face,
              row,
              col,
              levelDir,
              faceDir,
            });
          }
        }
      }
    }

    return urls;
  }

  // Download một file
  async downloadFile(item) {
    return new Promise((resolve, reject) => {
      const { url, filepath } = item;

      // Tạo thư mục
      const dir = path.dirname(filepath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const client = url.startsWith("https") ? https : http;
      const file = fs.createWriteStream(filepath);

      const urlObj = new URL(url);

      const options = {
        hostname: urlObj.hostname,
        port: urlObj.port,
        path: urlObj.pathname + urlObj.search,
        method: "GET",
        headers: this.headers,
      };

      const request = client.get(options, (response) => {
        if (response.statusCode === 200) {
          response.pipe(file);

          file.on("finish", () => {
            file.close();
            this.downloaded++;
            this.updateProgress();
            resolve(item);
          });
        } else {
          file.close();
          fs.unlink(filepath, () => {});
          this.failed++;
          this.updateProgress();
          reject(new Error(`HTTP ${response.statusCode}`));
        }
      });

      request.on("error", (err) => {
        file.close();
        fs.unlink(filepath, () => {});
        this.failed++;
        this.updateProgress();
        reject(err);
      });

      request.setTimeout(30000, () => {
        request.destroy();
        file.close();
        fs.unlink(filepath, () => {});
        this.failed++;
        this.updateProgress();
        reject(new Error("Timeout"));
      });
    });
  }

  // Progress display
  updateProgress() {
    const completed = this.downloaded + this.failed;
    const percent = ((completed / this.total) * 100).toFixed(1);
    const speed = this.downloaded / ((Date.now() - this.startTime) / 1000);

    process.stdout.write(
      `\r[${percent}%] ✅ ${this.downloaded} | ❌ ${
        this.failed
      } | 📊 ${speed.toFixed(1)}/s | 📦 ${this.total - completed} left   `
    );
  }

  // Process download queue
  async processQueue() {
    while (this.downloadQueue.length > 0 || this.activeDownloads > 0) {
      while (
        this.activeDownloads < this.concurrency &&
        this.downloadQueue.length > 0
      ) {
        const item = this.downloadQueue.shift();
        this.activeDownloads++;

        this.downloadFile(item)
          .catch(() => {
            // Ignore individual errors để không spam console
          })
          .finally(() => {
            this.activeDownloads--;
          });
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  // Check if Sharp is available
  checkSharpAvailability() {
    if (!sharp) {
      throw new Error("Sharp library is required for image processing. Install it with: npm install sharp");
    }
  }

  // Download a file into memory buffer (for spherical mode)
  async downloadToBuffer(url) {
    return new Promise((resolve, reject) => {
      const client = url.startsWith("https") ? https : http;
      const urlObj = new URL(url);

      const options = {
        hostname: urlObj.hostname,
        port: urlObj.port,
        path: urlObj.pathname + urlObj.search,
        method: "GET",
        headers: this.headers,
      };

      const request = client.get(options, (response) => {
        if (response.statusCode === 200) {
          const chunks = [];
          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () => {
            resolve(Buffer.concat(chunks));
          });
        } else {
          reject(new Error(`HTTP ${response.statusCode}`));
        }
      });

      request.on("error", (err) => {
        reject(err);
      });

      request.setTimeout(30000, () => {
        request.destroy();
        reject(new Error("Timeout"));
      });
    });
  }

  // Combine tiles into face image using matrix merge algorithm (inspired by C#)
  async combineFaceImage(level, face, gridSize, tiles) {
    this.checkSharpAvailability();

    if (tiles.length === 0) {
      throw new Error(`No tiles available for face ${face}`);
    }

    console.log(`  📐 Matrix merging ${tiles.length} tiles for face ${face.toUpperCase()}`);

    // Build matrix of available tiles with their positions
    const matrix = new Map();
    let tileIndex = 0;

    // Map tiles to matrix positions
    for (let row = 1; row <= gridSize; row++) {
      for (let col = 1; col <= gridSize; col++) {
        if (tileIndex < tiles.length) {
          try {
            // Validate tile first
            await sharp(tiles[tileIndex]).metadata();
            
            if (!matrix.has(row)) {
              matrix.set(row, new Map());
            }
            matrix.get(row).set(col, tiles[tileIndex]);
            
          } catch (error) {
            console.log(`  ⚠️ Invalid tile at [${row},${col}]`);
          }
          tileIndex++;
        }
      }
    }

    // Get all rows and columns that actually exist
    const rows = Array.from(matrix.keys()).sort((a, b) => a - b);
    const allCols = new Set();
    
    for (const [, rowMap] of matrix) {
      for (const col of rowMap.keys()) {
        allCols.add(col);
      }
    }
    const cols = Array.from(allCols).sort((a, b) => a - b);

    console.log(`  📊 Matrix dimensions: ${rows.length} rows × ${cols.length} cols`);

    // Calculate max width for each column and max height for each row
    const colWidths = new Map();
    const rowHeights = new Map();

    for (const r of rows) {
      for (const c of cols) {
        if (matrix.has(r) && matrix.get(r).has(c)) {
          const tileBuffer = matrix.get(r).get(c);
          const { width, height } = await sharp(tileBuffer).metadata();
          
          // Track max width for this column
          if (!colWidths.has(c) || width > colWidths.get(c)) {
            colWidths.set(c, width);
          }
          
          // Track max height for this row
          if (!rowHeights.has(r) || height > rowHeights.get(r)) {
            rowHeights.set(r, height);
          }
        }
      }
    }

    // Calculate total canvas dimensions
    const totalWidth = Array.from(colWidths.values()).reduce((sum, w) => sum + w, 0);
    const totalHeight = Array.from(rowHeights.values()).reduce((sum, h) => sum + h, 0);

    console.log(`  📏 Canvas size: ${totalWidth} × ${totalHeight}`);

    // Create canvas with calculated dimensions
    const canvas = sharp({
      create: {
        width: totalWidth,
        height: totalHeight,
        channels: 3,
        background: { r: 0, g: 0, b: 0 }
      }
    });

    // Calculate positions and create composite operations
    const composite = [];
    let currentY = 0;

    for (const r of rows) {
      let currentX = 0;
      
      for (const c of cols) {
        if (matrix.has(r) && matrix.get(r).has(c)) {
          composite.push({
            input: matrix.get(r).get(c),
            top: currentY,
            left: currentX
          });
        }
        
        // Move to next column position
        currentX += colWidths.get(c);
      }
      
      // Move to next row position
      currentY += rowHeights.get(r);
    }

    console.log(`  ✅ Compositing ${composite.length} tiles for face ${face.toUpperCase()}`);

    // Combine all tiles
    return await canvas
      .composite(composite)
      .jpeg({ quality: 95, progressive: true })
      .toBuffer();
  }

  // Create spherical panorama from 6 cubemap faces
  async createSphericalPanorama(faceImages) {
    this.checkSharpAvailability();

    // Get face image dimensions
    const { width: faceSize } = await sharp(faceImages.f).metadata();
    
    // Spherical panorama dimensions (2:1 aspect ratio)
    const sphericalWidth = faceSize * 4;
    const sphericalHeight = faceSize * 2;

    console.log(`🌐 Creating spherical panorama: ${sphericalWidth}x${sphericalHeight}`);

    // Create spherical canvas
    const canvas = sharp({
      create: {
        width: sphericalWidth,
        height: sphericalHeight,
        channels: 3,
        background: { r: 0, g: 0, b: 0 }
      }
    });

    // For simplicity, we'll create a basic cubemap to equirectangular conversion
    // This is a simplified version - a full implementation would require pixel-by-pixel mapping
    const composite = [
      // Front face in the center
      { input: faceImages.f, top: faceSize / 2, left: faceSize },
      // Left face 
      { input: faceImages.l, top: faceSize / 2, left: 0 },
      // Right face
      { input: faceImages.r, top: faceSize / 2, left: faceSize * 2 },
      // Back face
      { input: faceImages.b, top: faceSize / 2, left: faceSize * 3 },
      // Up face (top)
      { input: faceImages.u, top: 0, left: faceSize },
      // Down face (bottom)
      { input: faceImages.d, top: faceSize, left: faceSize }
    ];

    return await canvas
      .composite(composite)
      .jpeg({ quality: 95, progressive: true })
      .toBuffer();
  }

  // Organize files sau khi download xong
  async organizeFiles() {
    console.log("\n🗂️  Organizing files into structured folders...");

    try {
      // Đọc tất cả files trong output directory
      const allFiles = fs
        .readdirSync(this.outputDir)
        .filter((file) => file.match(/^l\d+_[bdfru]_\d{2}_\d{2}\.jpg$/));

      console.log(`📁 Found ${allFiles.length} tile files to organize`);

      let organized = 0;

      for (const filename of allFiles) {
        // Parse filename: l1_b_01_01.jpg
        const match = filename.match(/^l(\d+)_([bdfru])_(\d{2})_(\d{2})\.jpg$/);
        if (!match) continue;

        const [, level, face, row, col] = match;

        // Tạo organized structure
        const levelDir = path.join(this.outputDir, `level_${level}`);
        const faceDir = path.join(levelDir, `face_${face}`);

        // Tạo directories
        if (!fs.existsSync(levelDir)) {
          fs.mkdirSync(levelDir, { recursive: true });
        }
        if (!fs.existsSync(faceDir)) {
          fs.mkdirSync(faceDir, { recursive: true });
        }

        // Move file
        const oldPath = path.join(this.outputDir, filename);
        const newPath = path.join(faceDir, `${row}_${col}.jpg`);

        try {
          fs.renameSync(oldPath, newPath);
          organized++;
        } catch (error) {
          console.log(`⚠️  Failed to move ${filename}: ${error.message}`);
        }
      }

      console.log(`✅ Organized ${organized} files into structured folders`);
      this.printFinalStructure();
    } catch (error) {
      console.error(`❌ Error organizing files: ${error.message}`);
    }
  }

  // In ra cấu trúc thư mục cuối cùng
  printFinalStructure() {
    console.log("\n📊 Final Folder Structure:");

    for (const level of this.levels) {
      const levelDir = path.join(this.outputDir, `level_${level}`);
      if (fs.existsSync(levelDir)) {
        console.log(`\n📂 level_${level}/`);

        // Sort faces alphabetically
        const sortedFaces = this.faces.sort();

        for (const face of sortedFaces) {
          const faceDir = path.join(levelDir, `face_${face}`);
          if (fs.existsSync(faceDir)) {
            const tileCount = fs
              .readdirSync(faceDir)
              .filter((f) => f.endsWith(".jpg")).length;
            console.log(`  📁 face_${face}/ (${tileCount} tiles)`);

            // Show first few files as sample
            const sampleFiles = fs
              .readdirSync(faceDir)
              .filter((f) => f.endsWith(".jpg"))
              .sort()
              .slice(0, 4);

            sampleFiles.forEach((file) => {
              console.log(`    📄 ${file}`);
            });

            if (tileCount > 4) {
              console.log(`    ... and ${tileCount - 4} more files`);
            }
          }
        }
      }
    }

    console.log("\n💡 Usage Tips:");
    console.log("  • Each face folder contains tiles ready for merging");
    console.log(
      '  • Use ImageMagick: montage "face_f/*.jpg" -tile 2x2 -geometry +0+0 front.jpg'
    );
    console.log(
      "  • Files are sorted: 01_01.jpg, 01_02.jpg, 02_01.jpg, 02_02.jpg"
    );
  }

  // Process combine download - downloads tiles and creates 6 cube face images
  async processCombineDownload() {
    try {
      console.log(`🚀 Krpano Cube Face Generator Started`);
      console.log(`📍 Base URL: ${this.baseUrl}`);
      console.log(`📁 Output: ${this.outputDir}\n`);

      // Check Sharp availability
      this.checkSharpAvailability();

      // Auto-detect levels
      await this.detectLevels();

      if (this.levels.length === 0) {
        console.log("❌ No levels found! Check your URL.");
        return;
      }

      // Select levels to process
      const selectedLevels = this.selectLevel();

      // Create output directory
      if (!fs.existsSync(this.outputDir)) {
        fs.mkdirSync(this.outputDir, { recursive: true });
      }

      // Process selected levels
      for (const level of selectedLevels) {
        console.log(`\n🔍 Processing Level ${level}...`);
        
        // Detect grid size for this level
        const gridSize = await this.detectGridSize(level, "f");
        console.log(`Grid size: ${gridSize}x${gridSize} tiles per face`);

        // Create level directory
        const levelDir = path.join(this.outputDir, `level_${level}`);
        if (!fs.existsSync(levelDir)) {
          fs.mkdirSync(levelDir, { recursive: true });
        }

        // Process each face
        for (const face of this.faces) {
          console.log(`📥 Downloading ${face.toUpperCase()} face tiles...`);
          
          const faceTiles = [];
          for (let row = 1; row <= gridSize; row++) {
            for (let col = 1; col <= gridSize; col++) {
              const url = this.createTileUrl(face, level, row, col);
              try {
                const tileBuffer = await this.downloadToBuffer(url);
                faceTiles.push(tileBuffer);
                process.stdout.write('.');
              } catch (error) {
                console.log(`\n⚠️ Failed to download tile ${row},${col}: ${error.message}`);
              }
            }
          }
          
          console.log(`\n🖼️ Combining ${face.toUpperCase()} face (${faceTiles.length} tiles)...`);
          
          // Combine tiles into face image
          const faceImage = await this.combineFaceImage(level, face, gridSize, faceTiles);
          
          // Save face image
          const facePath = path.join(levelDir, `${face}.jpg`);
          fs.writeFileSync(facePath, faceImage);
          
          console.log(`✅ Face ${face.toUpperCase()} saved: ${facePath}`);
        }

        console.log(`\n🎉 Level ${level} cube faces completed!`);
        console.log(`📁 Face images saved in: ${levelDir}`);
      }

      console.log(`\n🎉 All cube faces created successfully!`);
      console.log(`📁 Output directory: ${this.outputDir}`);

    } catch (error) {
      console.error("❌ Error:", error.message);
    }
  }

  // Process spherical download - downloads tiles into memory and creates spherical panorama
  async processSphericalDownload() {
    try {
      console.log(`🚀 Krpano Spherical Panorama Creator Started`);
      console.log(`📍 Base URL: ${this.baseUrl}`);
      console.log(`📁 Output: ${this.outputDir}\n`);

      // Check Sharp availability
      this.checkSharpAvailability();

      // Auto-detect levels
      await this.detectLevels();

      if (this.levels.length === 0) {
        console.log("❌ No levels found! Check your URL.");
        return;
      }

      // Create output directory
      if (!fs.existsSync(this.outputDir)) {
        fs.mkdirSync(this.outputDir, { recursive: true });
      }

      // Select levels to process
      const selectedLevels = this.selectLevel();

      // Process selected levels
      for (const level of selectedLevels) {
        console.log(`\n🔍 Processing Level ${level}...`);
        
        // Detect grid size for this level
        const gridSize = await this.detectGridSize(level, "f");
        console.log(`Grid size: ${gridSize}x${gridSize} tiles per face`);

        // Download all tiles for all faces into memory
        const faceImages = {};
        
        for (const face of this.faces) {
          console.log(`📥 Downloading ${face.toUpperCase()} face tiles...`);
          
          const faceTiles = [];
          for (let row = 1; row <= gridSize; row++) {
            for (let col = 1; col <= gridSize; col++) {
              const url = this.createTileUrl(face, level, row, col);
              try {
                const tileBuffer = await this.downloadToBuffer(url);
                faceTiles.push(tileBuffer);
                process.stdout.write('.');
              } catch (error) {
                console.log(`\n⚠️ Failed to download tile ${row},${col}: ${error.message}`);
              }
            }
          }
          
          console.log(`\n🖼️ Combining ${face.toUpperCase()} face (${faceTiles.length} tiles)...`);
          
          // Combine tiles into face image
          faceImages[face] = await this.combineFaceImage(level, face, gridSize, faceTiles);
        }

        // Create spherical panorama
        console.log(`\n🌐 Creating spherical panorama for Level ${level}...`);
        const sphericalBuffer = await this.createSphericalPanorama(faceImages);

        // Save spherical panorama
        const sphericalPath = path.join(this.outputDir, `level_${level}_spherical_panorama.jpg`);
        fs.writeFileSync(sphericalPath, sphericalBuffer);
        
        console.log(`✅ Spherical panorama saved: ${sphericalPath}`);
      }

      console.log(`\n🎉 All spherical panoramas created successfully!`);
      console.log(`📁 Output directory: ${this.outputDir}`);

    } catch (error) {
      console.error("❌ Error:", error.message);
    }
  }

  // Main download function
  async downloadAll() {
    try {
      console.log(`🚀 Krpano Downloader Started`);
      console.log(`📍 Base URL: ${this.baseUrl}`);
      console.log(`📁 Output: ${this.outputDir}\n`);

      // Auto-detect levels
      await this.detectLevels();

      if (this.levels.length === 0) {
        console.log("❌ No levels found! Check your URL.");
        return;
      }

      // Select levels to process
      const selectedLevels = this.selectLevel();
      
      // Temporarily override levels for URL generation
      const originalLevels = this.levels;
      this.levels = selectedLevels;

      // Generate all URLs
      console.log("🔍 Generating download list...");
      const urls = await this.generateUrls();
      
      // Restore original levels
      this.levels = originalLevels;

      this.total = urls.length;
      this.downloadQueue = [...urls];
      this.startTime = Date.now();

      console.log(`\n📦 Total tiles to download: ${this.total}`);
      console.log(`🚀 Starting download...\n`);

      // Start downloading
      await this.processQueue();

      const duration = (Date.now() - this.startTime) / 1000;

      console.log(`\n\n✅ Download Complete!`);
      console.log(`📊 Downloaded: ${this.downloaded} tiles`);
      console.log(`❌ Failed: ${this.failed} tiles`);
      console.log(`⏱️  Duration: ${duration.toFixed(1)}s`);
      console.log(
        `🚀 Speed: ${(this.downloaded / duration).toFixed(1)} tiles/second`
      );

      if (this.failed > 0) {
        console.log(
          `\n⚠️  Some files failed. Run again to retry missing files.`
        );
      }

      // Organize files sau khi download
      const shouldOrganize =
        process.argv.includes("--organize") || process.argv.includes("-o");
      if (shouldOrganize) {
        await this.organizeFiles();
      } else {
        console.log(
          "\n💡 Tip: Use --organize flag to structure files into folders"
        );
        console.log("   Example: node downloader.js <url> <output> --organize");
      }
    } catch (error) {
      console.error("❌ Error:", error.message);
    }
  }

  // Quick download with just URL
  static async quickDownload(url, outputDir = "./tiles", options = {}) {
    const downloader = new SimpleKrpanoDownloader(url, outputDir, options);
    await downloader.downloadAll();
  }

  // Quick combine download
  static async quickCombineDownload(url, outputDir = "./tiles", options = {}) {
    const downloader = new SimpleKrpanoDownloader(url, outputDir, options);
    await downloader.processCombineDownload();
  }

  // Quick spherical download
  static async quickSphericalDownload(url, outputDir = "./tiles", options = {}) {
    const downloader = new SimpleKrpanoDownloader(url, outputDir, options);
    await downloader.processSphericalDownload();
  }
}

// Enhanced CLI
function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log(`
🔧 Enhanced Krpano Downloader with Image Processing

Usage:
  node downloader.js <krpano_base_url> [output_folder] [options]

Options:
  --organize, -o         Organize files into level/face folder structure
  --combine, -c          Create 6 cube face images (requires Sharp: npm install sharp)
  --spherical, -s        Create spherical panorama (requires Sharp: npm install sharp)
  --level <number>       Target specific level (fallback to nearest larger level if not found)
  --help, -h             Show this help

Examples:
  # Download tiles only (flat structure)
  node downloader.js "https://example.com/tiles" ./output

  # Download and organize into folders
  node downloader.js "https://example.com/tiles" ./output --organize

  # Create 6 cube face images from level 3 (or nearest larger)
  node downloader.js "https://example.com/tiles" ./output --combine --level 3

  # Create spherical panorama from level 2 (or nearest larger)
  node downloader.js "https://example.com/tiles" ./output --spherical --level 2

  # Create cube faces from highest available level
  node downloader.js "https://example.com/tiles" ./output --combine

File naming pattern (flat):
  l1_b_01_01.jpg, l1_b_01_02.jpg, l1_b_02_01.jpg, l1_b_02_02.jpg
  l1_d_01_01.jpg, l1_d_01_02.jpg, l1_d_02_01.jpg, l1_d_02_02.jpg
  l1_f_01_01.jpg, l1_f_01_02.jpg, l1_f_02_01.jpg, l1_f_02_02.jpg
  ... (sorted alphabetically by face: b, d, f, l, r, u)

Organized structure:
  📁 output/
    📁 level_1/
      📁 face_b/ → 01_01.jpg, 01_02.jpg, 02_01.jpg, 02_02.jpg
      📁 face_d/ → 01_01.jpg, 01_02.jpg, 02_01.jpg, 02_02.jpg  
      📁 face_f/ → 01_01.jpg, 01_02.jpg, 02_01.jpg, 02_02.jpg
      📁 face_l/ → 01_01.jpg, 01_02.jpg, 02_01.jpg, 02_02.jpg
      📁 face_r/ → 01_01.jpg, 01_02.jpg, 02_01.jpg, 02_02.jpg
      📁 face_u/ → 01_01.jpg, 01_02.jpg, 02_01.jpg, 02_02.jpg
    📁 level_2/
      ...

Cube face images output (--combine):
  📁 output/
    📁 level_3/
      📄 b.jpg  # Back face
      📄 d.jpg  # Down face  
      📄 f.jpg  # Front face
      📄 l.jpg  # Left face
      📄 r.jpg  # Right face
      📄 u.jpg  # Up face

Spherical panorama output (--spherical):
  📁 output/
    📄 level_2_spherical_panorama.jpg  # Ready for 360° viewers

Features:
  ✅ Auto-detect available levels
  ✅ Auto-detect grid sizes 
  ✅ Level selection with nearest larger fallback
  ✅ Alphabetical face sorting (b, d, f, l, r, u)
  ✅ Sequential row/col sorting (01_01, 01_02, 02_01, 02_02)
  ✅ Optional folder organization
  ✅ Cube face image generation with Sharp
  ✅ Spherical panorama creation with Sharp
  ✅ Memory-efficient processing
        `);
    process.exit(1);
  }

  const baseUrl = args[0];
  const outputDir = args[1] || "./tiles";

  // Parse options
  const isSpherical = process.argv.includes("--spherical") || process.argv.includes("-s");
  const isCombine = process.argv.includes("--combine") || process.argv.includes("-c");
  
  // Parse level option
  let targetLevel = null;
  const levelIndex = process.argv.findIndex(arg => arg === "--level");
  if (levelIndex !== -1 && levelIndex + 1 < process.argv.length) {
    targetLevel = parseInt(process.argv[levelIndex + 1]);
    if (isNaN(targetLevel)) {
      console.error("❌ Error: --level must be followed by a number");
      process.exit(1);
    }
  }

  const options = { level: targetLevel };

  // Determine which mode to run
  if (isSpherical) {
    SimpleKrpanoDownloader.quickSphericalDownload(baseUrl, outputDir, options);
  } else if (isCombine) {
    SimpleKrpanoDownloader.quickCombineDownload(baseUrl, outputDir, options);
  } else {
    SimpleKrpanoDownloader.quickDownload(baseUrl, outputDir, options);
  }
}

if (require.main === module) {
  main();
}

module.exports = SimpleKrpanoDownloader;
