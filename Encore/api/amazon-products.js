import { productListResponse } from '../server/amazon-api.js';

export const GET = () => productListResponse(process.env);
