import { v2 as cloudinary } from 'cloudinary';
import { env } from './env.js';
import { HttpError } from '../utils/errors.js';

export function getCloudinary() {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw new HttpError(503, 'Private document storage is not configured');
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  return cloudinary;
}

export function uploadPrivateFile(file) {
  const client = getCloudinary();
  const resourceType = file.mimetype === 'application/pdf' ? 'raw' : 'image';
  const format = file.mimetype === 'application/pdf' ? 'pdf' : file.mimetype === 'image/png' ? 'png' : 'jpg';
  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream({
      folder: 'lokal/worker-kyc',
      resource_type: resourceType,
      type: 'authenticated',
      format,
      unique_filename: true,
      overwrite: false,
    }, (error, result) => {
      if (error) return reject(error);
      if (!result) return reject(new Error('Cloudinary returned no uploaded asset'));
      resolve({ publicId: result.public_id, secureUrl: result.secure_url, resourceType, format });
    });
    stream.end(file.buffer);
  });
}

export function uploadServiceImage(file) {
  const client = getCloudinary();
  const format = file.mimetype === 'image/png' ? 'png' : 'jpg';
  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream({
      folder: 'lokal/services',
      resource_type: 'image',
      type: 'upload',
      format,
      unique_filename: true,
      overwrite: false,
    }, (error, result) => {
      if (error) return reject(error);
      if (!result) return reject(new Error('Cloudinary returned no uploaded image'));
      resolve({ publicId: result.public_id, secureUrl: result.secure_url });
    });
    stream.end(file.buffer);
  });
}
