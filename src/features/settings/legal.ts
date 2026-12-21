// Kebijakan Privasi + Syarat & Ketentuan — halaman BARU di v0.8.0,
// tidak ada di aplikasi lama. Ditulis untuk aplikasi local-first:
// data hanya ada di perangkat, tanpa akun, tanpa server, tanpa
// pelacakan. Teks Bahasa Indonesia, gaya yang sama seperti aplikasi.

export interface LegalSection {
  heading: string;
  body: string;
}

export interface LegalPage {
  title: string;
  intro: string;
  sections: LegalSection[];
}

export const PRIVACY_PAGE: LegalPage = {
  title: "Kebijakan Privasi",
  intro:
    "Aplikasi ini menyimpan data di perangkatmu sendiri. Sinkronisasi cloud bersifat pilihan dan mati secara default; selama mati, tidak ada akun dan tidak ada data yang dikirim ke mana pun.",
  sections: [
    {
      heading: "Data tersimpan di perangkatmu",
      body: "Pesanan, invoice, pembeli, produk, dan foto tersimpan di browser perangkatmu (IndexedDB). Selama sakelar Sinkronisasi cloud di Pengaturan mati, aplikasi tidak menghubungi server sama sekali.",
    },
    {
      heading: "Sinkronisasi cloud (pilihan)",
      body: "Bila kamu menyalakan Sinkronisasi cloud dan masuk dengan Google, data toko dan preferensi profilmu disalin ke database cloud milik toko (Neon, region Singapore) supaya tersinkron antar perangkat. Hanya akun Google yang terdaftar yang bisa masuk. Mematikan sakelar menghentikan sinkronisasi di perangkat itu; data lokal tetap utuh. Aplikasi tidak memakai pelacak, iklan, atau analitik pihak ketiga.",
    },
    {
      heading: "Backup ada di tanganmu",
      body: "File backup ZIP dibuat dan disimpan olehmu sendiri. File itu berisi seluruh datamu — termasuk data pembeli — jadi simpan di tempat yang aman dan jangan dibagikan sembarangan.",
    },
    {
      heading: "Foto",
      body: "Foto pesanan dan produk tersimpan lokal bersama datamu, dan ikut terunggah hanya bila Sinkronisasi cloud kamu nyalakan. Menghapus pesanan atau produk juga menghapus fotonya (atau lewat Sampah sesuai masa retensi).",
    },
    {
      heading: "Perubahan kebijakan",
      body: "Kebijakan ini bisa berubah seiring versi aplikasi. Perubahan besar akan dicatat di catatan versi.",
    },
  ],
};

export const TERMS_PAGE: LegalPage = {
  title: "Syarat & Ketentuan",
  intro:
    "Dengan memakai aplikasi ini, kamu menyetujui syarat di bawah ini.",
  sections: [
    {
      heading: "Pemakaian pribadi",
      body: "Aplikasi ini dibuat untuk pemakaian pribadi — pencatatan usaha jastip sendiri. Kamu bertanggung jawab atas isi data yang kamu masukkan.",
    },
    {
      heading: "Apa adanya",
      body: "Aplikasi disediakan apa adanya, tanpa jaminan ketersediaan atau kesesuaian untuk tujuan tertentu. Periksa lagi angka dan perhitungan sebelum dipakai untuk penagihan.",
    },
    {
      heading: "Backup tanggung jawabmu",
      body: "Data utamamu ada di perangkatmu; kehilangan perangkat atau menghapus data browser bisa menghilangkan datamu bila Sinkronisasi cloud tidak aktif. Buat backup ZIP secara berkala dan simpan di tempat yang aman.",
    },
    {
      heading: "Jangan bagikan backup sembarangan",
      body: "File backup berisi seluruh data usahamu, termasuk data pembeli. Hanya bagikan ke pihak yang kamu percaya.",
    },
    {
      heading: "Perubahan syarat",
      body: "Syarat ini bisa berubah; versi terbaru selalu ada di aplikasi.",
    },
  ],
};
