const http = require('http');
http.get('http://localhost:5555/api/state', (res) => {
    let data = '';
    res.on('data', (chunk) => { data += chunk; });
    res.on('end', () => {
        console.log('Status Code:', res.statusCode);
        try {
            const parsed = JSON.parse(data);
            if (parsed.error) console.log('Error:', parsed.error);
            else console.log('Success: State fetched');
        } catch (e) {
            console.log('Raw Data (truncated):', data.substring(0, 500));
        }
    });
}).on('error', (err) => {
    console.log('Error:', err.message);
});
