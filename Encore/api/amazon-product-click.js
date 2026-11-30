import { productClickResponse } from '../server/amazon-api.js';

export const POST = request => productClickResponse(request, process.env);
