export async function onRequest(context) {
  const { request, params } = context;
  const path = Array.isArray(params.path) ? params.path.join('/') : params.path;
  const url = new URL(request.url);
  const search = url.search;
  
  const targetUrl = `https://cdn.deflock.me/regions/${path}${search}`;
  
  try {
    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': request.headers.get('User-Agent') || 'Cloudflare-Worker',
      }
    });
    
    // Create a new response to allow modifying headers
    const newResponse = new Response(response.body, response);
    
    // Add CORS headers
    newResponse.headers.set('Access-Control-Allow-Origin', '*');
    newResponse.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    return newResponse;
  } catch (error) {
    return new Response(`Error proxying request: ${error.message}`, { status: 500 });
  }
}
