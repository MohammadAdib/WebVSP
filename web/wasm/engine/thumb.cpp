// Previews of .vsp3 files, for the desktop app's File Explorer thumbnails (web/desktop/thumbnails):
// opens a model, tessellates its shown geoms as the 3D view does (the GUI's u/w tessellation), and
// draws them shaded, outlined, on a transparent background, from the direction the 3D view
// starts in, into a PNG. Run with Node (web/desktop/thumbnails/vspthumb.cjs):
//   vspthumb <model.vsp3> <out.png> [size]
// Exits 0 with the PNG written, 2 if the model has nothing to draw, 1 if it couldn't be read.

#include "VSP_Geom_API.h"
#include "APIErrorMgr.h"
#include "Vec3d.h"
#include "Vehicle.h"
#include "VehicleMgr.h"

#define STB_IMAGE_WRITE_STATIC
#define STB_IMAGE_WRITE_IMPLEMENTATION
#include "stb_image_write.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

using std::string;
using std::vector;

namespace
{

struct Tri
{
    vec3d p[3], n[3];
};

/** The shown geoms' triangles, split into solid ones and see-through disks (propellers drawn as
 *  disks), each vertex with its normal. */
void Collect( vector< Tri > &solid, vector< Tri > &disks )
{
    Vehicle *veh = VehicleMgr.GetVehicle();
    for ( const string &id : vsp::FindGeoms() )
    {
        if ( !vsp::GetSetFlag( id, vsp::SET_SHOWN ) || vsp::GetGeomDrawType( id ) == vsp::GEOM_DRAW_NONE )
        {
            continue;
        }
        Geom *geom = veh ? veh->FindGeom( id ) : nullptr;
        int nsurf = vsp::GetTotalNumSurfs( id );
        for ( int s = 0; s < nsurf; s++ )
        {
            vector< double > u, w;
            vsp::GetUWTess01( id, s, u, w );
            if ( u.size() < 2 || w.size() < 2 )
            {
                continue;
            }
            vector< double > us, ws;
            for ( double uu : u )
            {
                for ( double ww : w )
                {
                    us.push_back( uu );
                    ws.push_back( ww );
                }
            }
            vector< vec3d > p = vsp::CompVecPnt01( id, s, us, ws );
            vector< vec3d > n = vsp::CompVecNorm01( id, s, us, ws );
            const VspSurf *vs = geom ? geom->GetSurfPtr( s ) : nullptr;
            vector< Tri > &out = vs && vs->GetSurfType() == vsp::DISK_SURF ? disks : solid;
            size_t nw = w.size();
            for ( size_t i = 0; i + 1 < u.size(); i++ )
            {
                for ( size_t j = 0; j + 1 < nw; j++ )
                {
                    size_t a = i * nw + j, b = a + nw, c = b + 1, d = a + 1;
                    out.push_back( { { p[a], p[b], p[c] }, { n[a], n[b], n[c] } } );
                    out.push_back( { { p[a], p[c], p[d] }, { n[a], n[c], n[d] } } );
                }
            }
        }
        // Meshes (imported, CompGeom, VSPAERO's): triangles, flat
        string type = vsp::GetGeomTypeName( id );
        if ( nsurf == 0 && ( type == "Mesh" || type == "NGonMesh" ) )
        {
            vector< double > t = vsp::GetMeshGeomTriPnts( id );
            for ( size_t k = 0; k + 8 < t.size(); k += 9 )
            {
                vec3d a( t[k], t[k + 1], t[k + 2] ), b( t[k + 3], t[k + 4], t[k + 5] ), c( t[k + 6], t[k + 7], t[k + 8] );
                vec3d fn = cross( b - a, c - a );
                fn.normalize();
                solid.push_back( { { a, b, c }, { fn, fn, fn } } );
            }
        }
    }
    while ( vsp::ErrorMgrSingleton::getInstance().GetNumTotalErrors() )
    {
        vsp::ErrorMgrSingleton::getInstance().PopLastError();
    }
}

/** Drawn at SS times the size, then averaged down. */
const int SS = 3;

struct Canvas
{
    int n;
    vector< float > depth;  // nearest so far (larger = farther), +inf where empty
    vector< float > rgb;    // shaded colour, 0-1
    vector< float > alpha;  // coverage, 0-1
    explicit Canvas( int size ) : n( size ), depth( size * size, INFINITY ), rgb( size * size * 3, 0.f ), alpha( size * size, 0.f ) {}
};

/** The 3D view's starting direction (WebVSP's left iso): nose toward the viewer, +X up and to the
 *  right, +Y up and to the left, Z up. */
struct View
{
    vec3d f, r, u; // forward (into the picture), right, up
    double scale = 1, cx = 0, cy = 0;
    View()
    {
        f = vec3d( 1, 1, -0.9 );
        f.normalize();
        r = cross( f, vec3d( 0, 0, 1 ) );
        r.normalize();
        u = cross( r, f );
        u.normalize();
    }
    // Picture coordinates (pixels, y down) and depth
    void Project( const vec3d &p, double &x, double &y, double &z ) const
    {
        x = ( dot( p, r ) - cx ) * scale;
        y = ( cy - dot( p, u ) ) * scale;
        z = dot( p, f );
    }
};

/** Grey, lit from the upper left and front, as the 3D view shades a geom with no colour of its own. */
vec3d Shade( vec3d n, const View &v, double base )
{
    if ( dot( n, v.f ) > 0 )
    {
        n = n * -1.0; // the side facing the viewer
    }
    vec3d key = v.r * -0.5 + v.u * 0.8 - v.f * 0.6;
    key.normalize();
    vec3d fill = v.r * 0.7 + v.u * -0.2 - v.f * 0.7;
    fill.normalize();
    double d = std::max( 0.0, dot( n, key ) ) * 0.62 + std::max( 0.0, dot( n, fill ) ) * 0.22;
    vec3d h = key - v.f;
    h.normalize();
    double spec = std::pow( std::max( 0.0, dot( n, h ) ), 40.0 ) * 0.18;
    double c = std::min( 1.0, base * ( 0.32 + d ) + spec );
    return vec3d( c, c, c * 1.01 );
}

void Raster( Canvas &cv, const View &v, const Tri &t, bool see_through )
{
    double x[3], y[3], z[3];
    for ( int k = 0; k < 3; k++ )
    {
        v.Project( t.p[k], x[k], y[k], z[k] );
    }
    double area = ( x[1] - x[0] ) * ( y[2] - y[0] ) - ( x[2] - x[0] ) * ( y[1] - y[0] );
    if ( std::fabs( area ) < 1e-12 )
    {
        return;
    }
    int x0 = std::max( 0, ( int ) std::floor( std::min( { x[0], x[1], x[2] } ) ) );
    int x1 = std::min( cv.n - 1, ( int ) std::ceil( std::max( { x[0], x[1], x[2] } ) ) );
    int y0 = std::max( 0, ( int ) std::floor( std::min( { y[0], y[1], y[2] } ) ) );
    int y1 = std::min( cv.n - 1, ( int ) std::ceil( std::max( { y[0], y[1], y[2] } ) ) );
    for ( int py = y0; py <= y1; py++ )
    {
        for ( int px = x0; px <= x1; px++ )
        {
            double sx = px + 0.5, sy = py + 0.5;
            double w0 = ( ( x[1] - sx ) * ( y[2] - sy ) - ( x[2] - sx ) * ( y[1] - sy ) ) / area;
            double w1 = ( ( x[2] - sx ) * ( y[0] - sy ) - ( x[0] - sx ) * ( y[2] - sy ) ) / area;
            double w2 = 1 - w0 - w1;
            if ( w0 < 0 || w1 < 0 || w2 < 0 )
            {
                continue;
            }
            float depth = ( float ) ( w0 * z[0] + w1 * z[1] + w2 * z[2] );
            int i = py * cv.n + px;
            if ( depth >= cv.depth[i] )
            {
                continue;
            }
            vec3d n = t.n[0] * w0 + t.n[1] * w1 + t.n[2] * w2;
            if ( n.mag() < 1e-12 )
            {
                n = cross( t.p[1] - t.p[0], t.p[2] - t.p[0] );
            }
            n.normalize();
            if ( see_through )
            {
                // Over what's behind it, at a third: like the 3D view's disks
                vec3d c = Shade( n, v, 0.55 );
                const float a = 0.32f, below = cv.alpha[i] * ( 1 - a ), total = a + below;
                for ( int k = 0; k < 3; k++ )
                {
                    cv.rgb[3 * i + k] = ( ( float ) c[k] * a + cv.rgb[3 * i + k] * below ) / total;
                }
                cv.alpha[i] = total;
                continue;
            }
            vec3d c = Shade( n, v, 0.86 );
            cv.depth[i] = depth;
            cv.rgb[3 * i] = ( float ) c[0];
            cv.rgb[3 * i + 1] = ( float ) c[1];
            cv.rgb[3 * i + 2] = ( float ) c[2];
            cv.alpha[i] = 1;
        }
    }
}

/** Dark lines where the depth jumps: the model's outline, and where one part passes in front of
 *  another. */
void Outline( Canvas &cv, float jump )
{
    vector< uint8_t > edge( cv.n * cv.n, 0 );
    const int w = SS - 1;
    for ( int y = 0; y < cv.n; y++ )
    {
        for ( int x = 0; x < cv.n; x++ )
        {
            int i = y * cv.n + x;
            float d = cv.depth[i];
            if ( !std::isfinite( d ) )
            {
                continue;
            }
            for ( int dy = -w; dy <= w && !edge[i]; dy++ )
            {
                for ( int dx = -w; dx <= w; dx++ )
                {
                    int xx = x + dx, yy = y + dy;
                    if ( xx < 0 || yy < 0 || xx >= cv.n || yy >= cv.n )
                    {
                        continue;
                    }
                    float e = cv.depth[yy * cv.n + xx];
                    if ( !std::isfinite( e ) || e - d > jump )
                    {
                        edge[i] = 1;
                        break;
                    }
                }
            }
        }
    }
    for ( int i = 0; i < cv.n * cv.n; i++ )
    {
        if ( edge[i] )
        {
            for ( int k = 0; k < 3; k++ )
            {
                cv.rgb[3 * i + k] = 0.12f;
            }
        }
    }
}

int Render( int size, const char *out )
{
    vector< Tri > solid, disks;
    Collect( solid, disks );
    if ( solid.empty() && disks.empty() )
    {
        return 2;
    }

    View v;
    double lo[3] = { INFINITY, INFINITY, INFINITY }, hi[3] = { -INFINITY, -INFINITY, -INFINITY };
    for ( const vector< Tri > *set : { &solid, &disks } )
    {
        for ( const Tri &t : *set )
        {
            for ( const vec3d &p : t.p )
            {
                double c[3] = { dot( p, v.r ), dot( p, v.u ), dot( p, v.f ) };
                for ( int k = 0; k < 3; k++ )
                {
                    lo[k] = std::min( lo[k], c[k] );
                    hi[k] = std::max( hi[k], c[k] );
                }
            }
        }
    }
    int n = size * SS;
    double span = std::max( { hi[0] - lo[0], hi[1] - lo[1], 1e-9 } );
    v.scale = n * 0.92 / span;
    v.cx = ( lo[0] + hi[0] ) / 2 - n / 2.0 / v.scale;
    v.cy = ( lo[1] + hi[1] ) / 2 + n / 2.0 / v.scale;

    Canvas cv( n );
    for ( const Tri &t : solid )
    {
        Raster( cv, v, t, false );
    }
    Outline( cv, ( float ) ( ( hi[2] - lo[2] ) * 0.02 ) );
    for ( const Tri &t : disks )
    {
        Raster( cv, v, t, true );
    }

    // Averaged down, then straight (not premultiplied) alpha for the PNG
    vector< uint8_t > png( size * size * 4 );
    for ( int y = 0; y < size; y++ )
    {
        for ( int x = 0; x < size; x++ )
        {
            double c[3] = { 0, 0, 0 }, a = 0;
            for ( int sy = 0; sy < SS; sy++ )
            {
                for ( int sx = 0; sx < SS; sx++ )
                {
                    int i = ( y * SS + sy ) * n + x * SS + sx;
                    for ( int k = 0; k < 3; k++ )
                    {
                        c[k] += cv.rgb[3 * i + k] * cv.alpha[i];
                    }
                    a += cv.alpha[i];
                }
            }
            uint8_t *o = &png[4 * ( y * size + x )];
            for ( int k = 0; k < 3; k++ )
            {
                o[k] = ( uint8_t ) std::lround( a > 0 ? std::min( 1.0, c[k] / a ) * 255 : 0 );
            }
            o[3] = ( uint8_t ) std::lround( a / ( SS * SS ) * 255 );
        }
    }
    return stbi_write_png( out, size, size, 4, png.data(), size * 4 ) ? 0 : 1;
}

} // namespace

int main( int argc, char **argv )
{
    if ( argc < 3 )
    {
        fprintf( stderr, "usage: vspthumb <model.vsp3> <out.png> [size]\n" );
        return 1;
    }
    int size = argc > 3 ? std::max( 16, std::min( 1024, atoi( argv[3] ) ) ) : 256;
    vsp::VSPCheckSetup();
    vsp::ReadVSPFile( argv[1] );
    if ( vsp::ErrorMgrSingleton::getInstance().GetNumTotalErrors() && vsp::FindGeoms().empty() )
    {
        fprintf( stderr, "vspthumb: couldn't read %s\n", argv[1] );
        return 1;
    }
    vsp::Update();
    return Render( size, argv[2] );
}
