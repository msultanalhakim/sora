# Migrasi database

`../schema.sql` **sudah memuat semua perubahan di folder ini**. Untuk database baru cukup jalankan `schema.sql` lalu `seed.sql` (atau `npm run seed`), tidak perlu migrasi.

Folder ini hanya untuk **meng-upgrade database lama** yang dibuat sebelum perubahan tersebut. Jalankan berurutan sesuai nomor, **sekali saja**, sebelum menjalankan backend versi terbaru:

```bash
mysql -u root -p < backend/database/migrations/001_security_session.sql
mysql -u root -p < backend/database/migrations/002_interval_audit.sql
# ...dan seterusnya sampai 014
```

| No. | File | Isi |
| --- | --- | --- |
| 001 | `001_security_session.sql` | Pencabutan token (logout / ganti sandi) dan token media foto |
| 002 | `002_interval_audit.sql` | Interval wajib audit per cabang |
| 003 | `003_perf_index.sql` | Indeks performa "sesi terbaru per cabang" |
| 004 | `004_pulau_tenggat.sql` | Wilayah berbasis pulau dan tenggat baru (Major 15 hari, Minor/Observasi 30 hari) |
| 005 | `005_rename_role.sql` | Peran `AUDITOR_UQ` menjadi `AUDITOR` |
| 006 | `006_jadwal_childlist.sql` | Tanggal selesai audit (jadwal) dan child-list ceklis |
| 007 | `007_section_level.sql` | Tingkat item ceklis eksplisit: section judul (1.1) dan rincian (1.1.1) |
| 008 | `008_hapus_foto_cabang.sql` | Kolom foto cabang (`branches.image_url`) dihapus |
| 009 | `009_tindak_lanjut_bandara.sql` | Tautan tindak lanjut pihak bandara, nama pengisi tindak lanjut, tenggat baru (Major 60 hari, lainnya 90 hari) |
| 010 | `010_verifikasi_log.sql` | Verifikasi tindak lanjut per NC, riwayat versi, log aktivitas |
| 011 | `011_link_email_bulan.sql` | Email pengisi tindak lanjut dan token link yang bisa ditampilkan ulang |
| 012 | `012_referensi_ketidaksesuaian.sql` | Kolom `nc_reference` (Referensi Ketidaksesuaian) pada temuan NC; juga dibuat otomatis saat server start |
| 013 | `013_pernah_terlambat.sql` | Kolom `audit_sessions.was_late`: penanda cabang pernah terlambat menindaklanjuti NCR; juga dibuat otomatis saat server start |
| 014 | `014_isago.sql` | Ceklis ISAGO: `branches.is_isago`, `audit_scope` pada kategori & item ceklis, `audit_sessions.is_isago`; juga dibuat otomatis saat server start |

Perubahan skema berikutnya: tambahkan file bernomor lanjutan (`015_...sql`) **dan** perbarui `schema.sql` agar keduanya tetap sinkron.
