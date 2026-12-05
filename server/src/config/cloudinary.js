import { v2 as cloudinary } from 'cloudinary';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Os mesmos parâmetros que o antigo multer-storage-cloudinary enviava. O Cloudinary recusa
// formatos fora de allowed_formats; o limite de 2 MB quem aplica é o multer, antes do envio.
const uploadParams = {
  folder: 'casa-so-pimenta',
  allowed_formats: ['jpeg', 'jpg', 'png', 'webp'],
  max_file_size: 2 * 1024 * 1024,
  transformation: [{ quality: 'auto', fetch_format: 'auto' }]
};

// Envia a imagem (buffer do multer em memória) e resolve com a resposta do Cloudinary.
function uploadImage(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(uploadParams, (err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
    stream.end(buffer);
  });
}

export { cloudinary, uploadParams, uploadImage };
