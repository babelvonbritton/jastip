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
    "Aplikasi ini menyimpan semua data di perangkatmu sendiri. Tidak ada akun, tidak ada server, dan tidak ada data yang dikirim ke mana pun.",
  sections: [
    {
      heading: "Data tersimpan di perangkatmu",
      body: "Pesanan, invoice, pembeli, produk, dan foto hanya tersimpan di browser perangkatmu (IndexedDB). Aplikasi tidak mengirim data apa pun ke server, karena memang tidak ada server yang dihubungi.",
    },
    {
      heading: "Tanpa akun, tanpa pelacakan",
      body: "Tidak perlu daftar atau masuk dengan akun apa pun. Aplikasi tidak memakai pelacak, iklan, atau analitik pihak ketiga, dan tidak mengumpulkan data pemakaian.",
    },
    {
      heading: "Backup ada di tanganmu",
      body: "File backup ZIP dibuat dan disimpan olehmu sendiri. File itu berisi seluruh datamu — termasuk data pembeli — jadi simpan di tempat yang aman dan jangan dibagikan sembarangan.",
    },
    {
      heading: "Foto",
      body: "Foto pesanan dan produk tersimpan lokal bersama datamu. Menghapus pesanan atau produk juga menghapus fotonya (atau lewat Sampah sesuai masa retensi yang kamu atur).",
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
      body: "Karena data hanya ada di perangkatmu, kehilangan perangkat atau menghapus data browser bisa menghilangkan datamu. Buat backup ZIP secara berkala dan simpan di tempat yang aman.",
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
