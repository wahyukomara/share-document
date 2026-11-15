# Share Document - Spring Boot + ReactJS + PostgreSQL

Proyek konversi dan penulisan ulang aplikasi dokumen uploader dari PHP Laravel (`C:\xampp\htdocs\doc-uploader`) menjadi **Spring Boot 3 + ReactJS (Vite) + PostgreSQL**.

---

## 🛠️ Spesifikasi Teknologi

1. **Backend**:
   - Java 21
   - Spring Boot 3.3.4
   - Maven (`pom.xml`)
   - Spring Data JPA / Hibernate
2. **Database**:
   - PostgreSQL 18
   - Database: `shareNTT`
   - Schema: `shareNTT`
   - User: `postgres`
   - Password: `cena`
   - Tabel: `shareNTT.file_uploads_meta`
3. **Frontend**:
   - React 18 (SPA)
   - Vite
   - Lucide Icons & Axios
   - Modern Glassmorphic Dark UI (Inter & JetBrains Mono)
   - Asset otomatis di-build ke folder static Spring Boot (`src/main/resources/static`) sehingga hanya membutuhkan satu port (`8080`).

---

## 🚀 Fitur Utama

- **Penyembunyian Path Server**: Path penyimpanan server (`C:\xampp\htdocs`) di-masking menjadi `/Upload` sehingga path server tidak diketahui oleh pengguna.
- **Batasan Pembuatan Folder**: Pembuatan folder baru hanya diizinkan di dalam ruang penyimpanan yang diperbolehkan (`C:\xampp\htdocs`).
- **Drag & Drop + File Picker**: Pengguna dapat drag and drop file atau klik tombol **"Pilih File Dari Komputer"** untuk membuka dialog pemilihan file.
- **Informasi Uploader**: Setiap file yang diupload mencatat nama uploader ke PostgreSQL (`shareNTT.file_uploads_meta`) dan menampilkannya di kolom **"Diunggah Oleh"**.
- **Real-Time Progress & Speed**: Indikator upload dengan animasi progress bar, kecepatan transfer (MB/s), sisa waktu (ETA), dan status file.
- **Tabel Dokumen Lengkap**: Dilengkapi fitur pencarian/filter cepat, sorting, format ukuran dinamis, tanggal modifikasi, tombol copy path, download file, dan hapus file.
- **Opsi Penimpaan File**: Pilihan untuk menimpa file yang ada atau otomatis menambahkan penomoran `(1)`, `(2)` jika file sudah ada.
- **Live Chat & Kolaborasi Tim (Real-Time)**:
  - **Multi-Room Chat**: Kanal **🌐 Umum**, **📂 Folder Ini** (diskusi kontekstual sesuai direktori yang sedang dibuka), dan **📢 Info Tim**.
  - **Real-Time Update (SSE + Polling Fallback)**: Pesan terkirim dan tampil secara instan ke seluruh pengguna yang terhubung tanpa perlu refresh halaman.
  - **Indikator Pengguna Online**: Menampilkan daftar pengguna yang sedang aktif beserta fitur klik untuk `@mention`.
  - **Bagikan Dokumen ke Chat**: Tombol sekali klik pada tabel dokumen atau lampiran langsung dari panel chat (lengkap dengan kartu unduh langsung di dalam ruang obrolan).
  - **Kutipan Balasan (Reply), Emoji Cepat, Pencarian Pesan & Notifikasi Suara**.

---

## 🏃 Cara Menjalankan Aplikasi

### 1. Menjalankan Executable JAR
```bash
java -jar C:\Share\target\share-document-1.0.0.jar
```
Buka browser di:
```
http://localhost:8080/
```

### 2. Menjalankan via Maven
```bash
C:\maven\apache-maven-3.9.5\bin\mvn.cmd -f C:\Share\pom.xml spring-boot:run
```

### 3. Build Ulang Proyek
Jika melakukan perubahan pada UI di `frontend/`:
```bash
cd C:\Share\frontend
npm.cmd run build

cd C:\Share
C:\maven\apache-maven-3.9.5\bin\mvn.cmd clean package -DskipTests
```


---

## ⚡ File Batch (.bat) untuk Menjalankan Aplikasi

Di folder `C:\Share`, telah disediakan file `.bat` siap pakai yang dapat langsung di-double-click:

1. **`run.bat` (Menu Interaktif)**:
   - Menu pilihan lengkap: Jalankan Standalone, Jalankan Dev Mode, Jalankan Backend saja, Jalankan Frontend saja, atau Build Ulang.

2. **`start_all.bat` (Rekomendasi Standalone / Sekali Klik)**:
   - Menjalankan Spring Boot yang menyajikan API Backend dan Frontend React di satu server port `8080`.
   - Otomatis membuka browser ke `http://localhost:8080/`.

3. **`start_dev.bat` (Mode Pengembangan / Hot Reload)**:
   - Membuka 2 jendela command prompt otomatis:
     - Jendela 1: Backend Spring Boot di port `8080`
     - Jendela 2: Frontend React Vite di port `3000` (dengan hot-reload instan)
   - Otomatis membuka browser ke `http://localhost:3000/`.

4. **`start_backend.bat`**:
   - Menjalankan hanya backend Spring Boot di port `8080`.

5. **`start_frontend.bat`**:
   - Menjalankan hanya frontend React (Vite Dev Server) di port `3000`.

6. **`build_project.bat`**:
   - Mem-build ulang seluruh aplikasi: meng-compile React UI ke folder static, lalu mem-package Spring Boot ke executable JAR `target/share-document-1.0.0.jar`.
