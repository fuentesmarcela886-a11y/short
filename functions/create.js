/**
 * @api {post} /create Create
 */

// Path: functions/create.js

// Use an exact match after the compact lookup. Never fall back on a quota error.
const lookupSql = `SELECT slug AS existSlug FROM (
  SELECT l.id,l.slug FROM fo_url_bins_v1 b
  CROSS JOIN json_each('[' || b.ids || ']') j
  CROSS JOIN links l
  WHERE b.k=(coalesce(unicode(substr(?1,-14,1)),0)*2767+coalesce(unicode(substr(?1,-10,1)),0)*769+coalesce(unicode(substr(?1,-18,1)),0)*251+coalesce(unicode(substr(?1,-8,1)),0)*79+coalesce(unicode(substr(?1,-4,1)),0)*17+coalesce(unicode(substr(?1,-1,1)),0)*11+length(?1))%8191 AND l.id=j.value AND l.url=?1
  UNION ALL
  SELECT id,slug FROM fo_url_recent_v1 WHERE url=?1
) ORDER BY id LIMIT 1`;
async function findSlug(db, url) {
    const ready = await db.prepare("SELECT 1 AS ready FROM sqlite_schema WHERE type='view' AND name='fo_url_recent_v1'").first();
    // Existing deployments can serve requests throughout the atomic index build.
    const sql = ready ? lookupSql : "SELECT slug AS existSlug FROM links WHERE url=?1 ORDER BY id LIMIT 1";
    return db.prepare(sql).bind(url).first();
}

function generateRandomString(length) {
    const characters = '1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let result = '';

    for (let i = 0; i < length; i++) {
        const randomIndex = Math.floor(Math.random() * characters.length);
        result += characters.charAt(randomIndex);
    }

    return result;
}

export async function onRequest(context) {
    if (context.request.method === 'OPTIONS') {
        return new Response(null, {
            headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'POST, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type',
                'Access-Control-Max-Age': '86400', // 24小时
            },
        });
    }
// export async function onRequestPost(context) {
    const { request, env } = context;
    const originurl = new URL(request.url);
    const clientIP = request.headers.get("x-forwarded-for") || request.headers.get("clientIP");
    const userAgent = request.headers.get("user-agent");
    const origin = `${originurl.protocol}//${originurl.hostname}`

    const options = {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    };
    const timedata = new Date();
    const formattedDate = new Intl.DateTimeFormat('zh-CN', options).format(timedata);
    const { url, slug } = await request.json();
    const corsHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400', // 24 hours
    };
    if (!url) return Response.json({ message: 'Missing required parameter: url.' });

    // url格式检查
    if (!/^https?:\/\/.{3,}/.test(url)) {
        return Response.json({ message: 'Illegal format: url.' },{
            headers: corsHeaders,
            status: 400
        })
    }

    // 自定义slug长度检查 2<slug<10 是否不以文件后缀结尾
    if (slug && (slug.length < 2 || slug.length > 10 || /.+\.[a-zA-Z]+$/.test(slug))) {
        return Response.json({ message: 'Illegal length: slug, (>= 2 && <= 10), or not ending with a file extension.' },{
            headers: corsHeaders,
            status: 400
        
        });
    }




    try {

        // 如果自定义slug
        if (slug) {
            const existUrl = await env.DB.prepare(`SELECT url as existUrl FROM links where slug = '${slug}'`).first()

            // url & slug 是一样的。
            if (existUrl && existUrl.existUrl === url) {
                return Response.json({ slug, link: `${origin}/${slug2}` },{
                    headers: corsHeaders,
                    status: 200
                })
            }

            // slug 已存在
            if (existUrl) {
                return Response.json({ message: 'Slug already exists.' },{
                    headers: corsHeaders,
                    status: 200  
                })
            }
        }

        // 目标 url 已存在
        const existSlug = slug ? null : await findSlug(env.DB, url);

        // url 存在且没有自定义 slug
        if (existSlug && !slug) {
            return Response.json({ slug: existSlug.existSlug, link: `${origin}/${existSlug.existSlug}` },{
                headers: corsHeaders,
                status: 200
            
            })
        }
        const bodyUrl = new URL(url);

        if (bodyUrl.hostname === originurl.hostname) {
            return Response.json({ message: 'You cannot shorten a link to the same domain.' }, {
                headers: corsHeaders,
                status: 400
            })
        }

        // 生成随机slug
        const slug2 = slug ? slug : generateRandomString(4);
        // console.log('slug', slug2);

        const info = await env.DB.prepare(`INSERT INTO links (url, slug, ip, status, ua, create_time) 
        VALUES ('${url}', '${slug2}', '${clientIP}',1, '${userAgent}', '${formattedDate}')`).run()

        return Response.json({ slug: slug2, link: `${origin}/${slug2}` },{
            headers: corsHeaders,
            status: 200
        })
    } catch (e) {
        // console.log(e);
        return Response.json({ message: e.message },{
            headers: corsHeaders,
            status: 500
        })
    }



}



